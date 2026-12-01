"use client";

import { useEffect, useRef, useState } from "react";
import {
  ConnectionQualityIndicator,
  DisconnectButton,
  GridLayout,
  MediaDeviceMenu,
  ParticipantTile,
  RoomAudioRenderer,
  RoomContext,
  TrackToggle,
  useConnectionState,
  useParticipants,
  useTracks,
} from "@livekit/components-react";
import {
  ConnectionState,
  ExternalE2EEKeyProvider,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import {
  CameraOff,
  Clock,
  Copy,
  Expand,
  LayoutGrid,
  Loader2,
  LogOut,
  PictureInPicture2,
  Settings2,
  ShieldCheck,
  Shrink,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { deviceErrorMessage } from "../device-errors";
import type {
  TelemedicineCredentials,
  TelemedicineDeviceChoices,
} from "../types";

interface TelemedicineSessionProps {
  credentials: TelemedicineCredentials;
  choices: TelemedicineDeviceChoices;
  onDisconnected: () => void;
  onError: (message: string) => void;
  onFinish?: () => Promise<void>;
  onCopyLink?: () => Promise<void>;
}

type Layout = "focus" | "grid";

/**
 * Política da sala: atendimento clínico só com áudio e vídeo. Compartilhar tela
 * e chat ficam desligados (podem expor dados de terceiros ou ficar registrados
 * fora do prontuário) e não existe gravação.
 */
const ROOM_FEATURES = { screenShare: false, chat: false } as const;

export function TelemedicineSession({
  credentials,
  choices,
  onDisconnected,
  onError,
  onFinish,
  onCopyLink,
}: TelemedicineSessionProps) {
  const [room, setRoom] = useState<Room | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [finishing, setFinishing] = useState(false);
  const [deviceWarning, setDeviceWarning] = useState("");
  const [layout, setLayout] = useState<Layout>("focus");
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const disconnectHandled = useRef(false);
  const shellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const keyProvider = new ExternalE2EEKeyProvider();
    // livekit-client/e2ee-worker
    const worker = new Worker("/livekit-client.e2ee.worker.js");
    const nextRoom = new Room({
      adaptiveStream: true,
      dynacast: true,
      disconnectOnPageLeave: true,
      encryption: { keyProvider, worker },
    });

    const handleDisconnected = () => {
      if (!disconnectHandled.current) {
        disconnectHandled.current = true;
        onDisconnected();
      }
    };
    const handleEncryptionError = () => {
      onError("Não foi possível manter a chamada com criptografia ponta a ponta.");
    };

    nextRoom.on(RoomEvent.Disconnected, handleDisconnected);
    nextRoom.on(RoomEvent.EncryptionError, handleEncryptionError);

    async function connect() {
      try {
        if (!credentials.e2ee_enabled || !credentials.e2ee_key) {
          throw new Error("E2EE_REQUIRED");
        }
        await keyProvider.setKey(credentials.e2ee_key);
        await nextRoom.setE2EEEnabled(true);
        await nextRoom.connect(credentials.server_url, credentials.token, {
          autoSubscribe: true,
        });
      } catch {
        if (active) {
          setConnecting(false);
          onError("Não foi possível iniciar a chamada com segurança.");
        }
        await nextRoom.disconnect();
        return;
      }

      // Falha de câmera/microfone não derruba a sala: a pessoa continua ouvindo
      // e vendo o outro lado e pode tentar de novo pela barra de controles.
      let deviceError: unknown = null;
      try {
        await nextRoom.localParticipant.setMicrophoneEnabled(
          choices.audioEnabled,
          choices.audioDeviceId ? { deviceId: choices.audioDeviceId } : undefined,
        );
      } catch (reason: unknown) {
        deviceError = reason;
      }
      try {
        await nextRoom.localParticipant.setCameraEnabled(
          choices.videoEnabled,
          choices.videoDeviceId ? { deviceId: choices.videoDeviceId } : undefined,
        );
      } catch (reason: unknown) {
        deviceError = deviceError ?? reason;
      }
      if (active) {
        if (deviceError) setDeviceWarning(deviceErrorMessage(deviceError));
        setRoom(nextRoom);
        setConnectedAt(Date.now());
        setConnecting(false);
      }
    }

    void connect();

    return () => {
      active = false;
      nextRoom.off(RoomEvent.Disconnected, handleDisconnected);
      nextRoom.off(RoomEvent.EncryptionError, handleEncryptionError);
      for (const publication of nextRoom.localParticipant.trackPublications.values()) {
        publication.track?.stop();
      }
      void nextRoom.disconnect();
      worker.terminate();
      setRoom(null);
    };
  }, [choices, credentials, onDisconnected, onError]);

  if (connecting || !room) {
    return (
      <div className="grid min-h-[420px] place-items-center rounded-2xl border border-border bg-card">
        <div className="text-center">
          <Loader2 className="mx-auto size-7 animate-spin text-primary" />
          <p className="mt-3 text-sm font-medium">Preparando conexão protegida...</p>
        </div>
      </div>
    );
  }

  return (
    <RoomContext.Provider value={room}>
      <div
        ref={shellRef}
        className="flex min-h-[70vh] flex-col overflow-hidden rounded-2xl border border-border bg-neutral-950 text-white shadow-2xl"
      >
        <SessionHeader
          connectedAt={connectedAt}
          onFinish={
            onFinish
              ? async () => {
                  setFinishing(true);
                  try {
                    await onFinish();
                    await room.disconnect();
                  } finally {
                    setFinishing(false);
                  }
                }
              : undefined
          }
          finishing={finishing}
        />
        {deviceWarning ? (
          <div
            role="status"
            className="flex items-start gap-2 border-b border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"
          >
            <CameraOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{deviceWarning}</span>
            <button
              type="button"
              onClick={() => setDeviceWarning("")}
              className="text-xs font-semibold text-amber-100/80 underline-offset-2 hover:underline"
            >
              Fechar aviso
            </button>
          </div>
        ) : null}
        <SessionStage layout={layout} />
        <RoomAudioRenderer />
        <ControlDock
          layout={layout}
          onLayout={setLayout}
          onCopyLink={onCopyLink}
          fullscreenTarget={shellRef}
        />
      </div>
    </RoomContext.Provider>
  );
}

function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const hours = Math.floor(minutes / 60);
  const mm = String(minutes % 60).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function SessionTimer({ since }: { since: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!since) return null;
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-white/80" aria-label="Tempo de atendimento">
      <Clock className="size-3.5" aria-hidden="true" />
      {formatElapsed(now - since)}
    </span>
  );
}

interface SessionHeaderProps {
  connectedAt: number | null;
  onFinish?: () => Promise<void>;
  finishing: boolean;
}

function SessionHeader({ connectedAt, onFinish, finishing }: SessionHeaderProps) {
  const state = useConnectionState();
  const participants = useParticipants();

  const labels: Record<ConnectionState, string> = {
    [ConnectionState.Disconnected]: "Desconectado",
    [ConnectionState.Connecting]: "Conectando",
    [ConnectionState.Connected]: "Conectado",
    [ConnectionState.Reconnecting]: "Reconectando",
    [ConnectionState.SignalReconnecting]: "Reconectando sinal",
  };
  const healthy = state === ConnectionState.Connected;

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-white/10 bg-black/40 px-4 py-3">
      <span className="inline-flex items-center gap-2 text-xs font-semibold">
        <ShieldCheck className="size-4 text-emerald-400" />
        Criptografia ponta a ponta
      </span>
      <span className="inline-flex items-center gap-2 text-xs text-white/70">
        <span className={cn("size-2 rounded-full", healthy ? "bg-emerald-400" : "animate-pulse bg-amber-400")} />
        {labels[state] || "Conectando"}
      </span>
      <span className="inline-flex items-center gap-2 text-xs text-white/70">
        <Users className="size-4" />
        {participants.length} de 2
      </span>
      <SessionTimer since={connectedAt} />
      <div className="ml-auto">
        {onFinish ? (
          <Button size="sm" variant="destructive" disabled={finishing} onClick={onFinish}>
            {finishing ? "Encerrando..." : "Encerrar atendimento"}
          </Button>
        ) : null}
      </div>
    </header>
  );
}

const dockButton =
  "group inline-flex h-12 min-w-12 flex-col items-center justify-center gap-0.5 rounded-xl px-2.5 !text-[10.5px] !font-medium !leading-tight text-white/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 sm:min-w-[72px]";

function ControlDock({
  layout,
  onLayout,
  onCopyLink,
  fullscreenTarget,
}: {
  layout: Layout;
  onLayout: (layout: Layout) => void;
  onCopyLink?: () => Promise<void>;
  fullscreenTarget: React.RefObject<HTMLDivElement | null>;
}) {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const sync = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  function toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void fullscreenTarget.current?.requestFullscreen?.();
  }

  return (
    <div
      role="toolbar"
      aria-label="Controles do atendimento"
      className="flex flex-wrap items-center justify-center gap-1 border-t border-white/10 bg-black/50 px-3 py-2 [&_.lk-button]:bg-transparent [&_.lk-button]:p-0"
    >
      <TrackToggle source={Track.Source.Microphone} className={cn(dockButton, "data-[lk-enabled=false]:bg-red-500/20 data-[lk-enabled=false]:text-red-200")}>
        <span>Microfone</span>
      </TrackToggle>
      <TrackToggle source={Track.Source.Camera} className={cn(dockButton, "data-[lk-enabled=false]:bg-red-500/20 data-[lk-enabled=false]:text-red-200")}>
        <span>Câmera</span>
      </TrackToggle>
      {ROOM_FEATURES.screenShare ? (
        <TrackToggle source={Track.Source.ScreenShare} className={dockButton}>
          <span>Tela</span>
        </TrackToggle>
      ) : null}
      <MediaDeviceMenu className={dockButton} title="Escolher microfone, câmera e alto-falante">
        <Settings2 className="size-[18px]" aria-hidden="true" />
        <span>Dispositivos</span>
      </MediaDeviceMenu>

      <span className="mx-1 hidden h-8 w-px bg-white/10 sm:block" aria-hidden="true" />

      <button
        type="button"
        className={dockButton}
        aria-pressed={layout === "grid"}
        onClick={() => onLayout(layout === "focus" ? "grid" : "focus")}
        title={layout === "focus" ? "Ver lado a lado" : "Destacar a outra pessoa"}
      >
        {layout === "focus" ? <LayoutGrid className="size-[18px]" /> : <PictureInPicture2 className="size-[18px]" />}
        <span>{layout === "focus" ? "Lado a lado" : "Destaque"}</span>
      </button>
      <button type="button" className={dockButton} onClick={toggleFullscreen} aria-pressed={fullscreen}>
        {fullscreen ? <Shrink className="size-[18px]" /> : <Expand className="size-[18px]" />}
        <span>{fullscreen ? "Sair da tela cheia" : "Tela cheia"}</span>
      </button>
      {onCopyLink ? (
        <button type="button" className={dockButton} onClick={() => void onCopyLink()} title="Copiar o link de convite do paciente">
          <Copy className="size-[18px]" aria-hidden="true" />
          <span>Convite</span>
        </button>
      ) : null}

      <span className="mx-1 hidden h-8 w-px bg-white/10 sm:block" aria-hidden="true" />

      <DisconnectButton className={cn(dockButton, "bg-red-600/90 text-white hover:bg-red-600")}>
        <LogOut className="size-[18px]" aria-hidden="true" />
        <span>Sair da sala</span>
      </DisconnectButton>
    </div>
  );
}

function SessionStage({ layout }: { layout: Layout }) {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], {
    onlySubscribed: false,
  });
  const participants = useParticipants();
  const remote = tracks.find((track) => !track.participant.isLocal && track.source === Track.Source.Camera);
  const local = tracks.find((track) => track.participant.isLocal && track.source === Track.Source.Camera);
  const main = remote ?? local;
  const pip = main === local ? undefined : local;

  return (
    <main className="relative min-h-0 flex-1 p-3">
      {participants.length < 2 ? (
        <div className="absolute inset-x-4 top-4 z-10 rounded-xl border border-white/10 bg-black/60 px-4 py-3 text-center text-sm text-white/80 backdrop-blur">
          Aguardando o outro participante entrar no atendimento.
        </div>
      ) : null}
      {layout === "grid" || !main ? (
        <GridLayout tracks={tracks} className="h-full min-h-[420px]">
          <ParticipantTile />
        </GridLayout>
      ) : (
        <div className="relative h-full min-h-[420px] overflow-hidden rounded-xl">
          <ParticipantTile trackRef={main} className="h-full min-h-[420px]" />
          {pip ? (
            <div className="absolute bottom-3 right-3 w-[min(28%,220px)] overflow-hidden rounded-xl border border-white/20 shadow-2xl">
              <ParticipantTile trackRef={pip} className="aspect-video" />
            </div>
          ) : null}
          {main.participant && !main.participant.isLocal ? (
            <div className="absolute left-3 top-3 rounded-lg bg-black/50 p-1.5 backdrop-blur" title="Qualidade da conexão">
              <ConnectionQualityIndicator participant={main.participant} />
            </div>
          ) : null}
        </div>
      )}
    </main>
  );
}
