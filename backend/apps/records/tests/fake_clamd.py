"""Servidor ClamAV falso: fala o protocolo INSTREAM por um socket real.

Falsifica só o antivírus. O cliente, o socket e o protocolo são os de produção.
"""

from __future__ import annotations

import contextlib
import socket
import struct
import threading


class FakeClamd:
    """Responde a cada conexão com o próximo item de ``replies``.

    O último item vale para as conexões seguintes. Uma lista de ``bytes`` é
    enviada em pedaços; ``None`` recebe o arquivo e nunca responde.
    """

    def __init__(self, *replies):
        self.replies = list(replies)
        self.commands: list[bytes] = []
        self.scanned: list[bytes] = []
        self._closing = threading.Event()

    def __enter__(self) -> FakeClamd:
        self._server = socket.create_server(("127.0.0.1", 0))
        self.host, self.port = self._server.getsockname()
        self._thread = threading.Thread(target=self._serve, daemon=True)
        self._thread.start()
        return self

    def __exit__(self, *exc_info) -> None:
        self._closing.set()
        # Uma conexão vazia acorda o accept() e encerra o laço.
        with contextlib.suppress(OSError):
            socket.create_connection((self.host, self.port), timeout=1).close()
        self._thread.join(timeout=5)
        self._server.close()

    def configure(self, settings, *, timeout: float = 5) -> None:
        settings.CLINICAL_UPLOAD_SCANNER_BACKEND = "clamd"
        settings.CLAMAV_HOST = self.host
        settings.CLAMAV_PORT = self.port
        settings.CLAMAV_TIMEOUT_SECONDS = timeout
        settings.CLAMAV_STREAM_CHUNK_BYTES = 1024

    def _serve(self) -> None:
        while True:
            connection, _ = self._server.accept()
            if self._closing.is_set():
                connection.close()
                return
            with connection, contextlib.suppress(OSError, EOFError):
                connection.settimeout(5)
                self._handle(connection)

    def _handle(self, connection: socket.socket) -> None:
        stream = connection.makefile("rb")
        command = b""
        while not command.endswith(b"\0"):
            command += self._read(stream, 1)
        self.commands.append(command)
        content = b""
        while size := struct.unpack("!I", self._read(stream, 4))[0]:
            content += self._read(stream, size)
        self.scanned.append(content)

        reply = self.replies[min(len(self.scanned), len(self.replies)) - 1]
        if reply is None:
            self._closing.wait(timeout=5)
            return
        for piece in [reply] if isinstance(reply, bytes) else reply:
            connection.sendall(piece)
            # Separa os pedaços em leituras diferentes no cliente.
            self._closing.wait(timeout=0.05)

    @staticmethod
    def _read(stream, size: int) -> bytes:
        data = stream.read(size)
        if len(data) != size:
            raise EOFError
        return data


def unreachable_clamd(settings) -> None:
    """Aponta para uma porta fechada: antivírus fora do ar."""

    with socket.create_server(("127.0.0.1", 0)) as server:
        port = server.getsockname()[1]
    settings.CLINICAL_UPLOAD_SCANNER_BACKEND = "clamd"
    settings.CLAMAV_HOST = "127.0.0.1"
    settings.CLAMAV_PORT = port
    settings.CLAMAV_TIMEOUT_SECONDS = 0.3
