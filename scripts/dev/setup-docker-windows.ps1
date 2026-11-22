#Requires -RunAsAdministrator
<#
.SYNOPSIS
    Prepara o Windows para rodar o Elo Terapêutico com Docker (Postgres, Redis, backend e frontend).

.DESCRIPTION
    Rode como administrador. O script é idempotente: pode ser executado de novo após reiniciar.

    1. Habilita o WSL 2 (recurso do Windows, Plataforma de Máquina Virtual e serviço WslService).
    2. Instala o Docker Desktop no disco escolhido, com os dados do WSL (imagens e volumes,
       incluindo o banco PostgreSQL) também nesse disco.

    Na primeira execução o Windows normalmente pede para reiniciar depois do passo 1.
    Reinicie e rode o script de novo para concluir o passo 2.

.PARAMETER InstallRoot
    Pasta base da instalação. Padrão: D:\Docker

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\dev\setup-docker-windows.ps1
#>
param(
    [string]$InstallRoot = "D:\Docker"
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

$dockerDir = Join-Path $InstallRoot "DockerDesktop"
$wslDataRoot = Join-Path $InstallRoot "wsl"
$restartNeeded = $false

Write-Step "Verificando recursos do Windows para o WSL 2"
foreach ($feature in @("Microsoft-Windows-Subsystem-Linux", "VirtualMachinePlatform")) {
    $state = (Get-WindowsOptionalFeature -Online -FeatureName $feature).State
    if ($state -ne "Enabled") {
        Write-Host "Habilitando $feature..."
        $result = Enable-WindowsOptionalFeature -Online -FeatureName $feature -All -NoRestart
        if ($result.RestartNeeded) { $restartNeeded = $true }
    } else {
        Write-Host "$feature já está habilitado."
    }
}

Write-Step "Liberando o serviço do WSL"
$wslService = Get-Service -Name "WslService" -ErrorAction SilentlyContinue
if ($wslService) {
    if ($wslService.StartType -eq "Disabled") {
        Set-Service -Name "WslService" -StartupType Manual
        Write-Host "WslService estava desativado; agora inicia sob demanda."
    } else {
        Write-Host "WslService já está liberado ($($wslService.StartType))."
    }
} else {
    Write-Host "WslService ainda não existe; será criado pelo 'wsl --update'."
}

if ($restartNeeded) {
    Write-Host ""
    Write-Host "Reinicie o Windows e rode este script de novo para instalar o Docker Desktop." -ForegroundColor Yellow
    exit 0
}

Write-Step "Atualizando o WSL e definindo a versão 2 como padrão"
wsl --update
wsl --set-default-version 2

Write-Step "Instalando o Docker Desktop em $dockerDir"
if (Test-Path (Join-Path $dockerDir "Docker Desktop.exe")) {
    Write-Host "Docker Desktop já está instalado em $dockerDir."
} else {
    New-Item -ItemType Directory -Force -Path $dockerDir, $wslDataRoot | Out-Null
    # O instalador mostra a licença do Docker para você aceitar.
    winget install --id Docker.DockerDesktop --exact --source winget `
        --override "install --backend=wsl-2 --installation-dir=$dockerDir --wsl-default-data-root=$wslDataRoot"
}

Write-Host ""
Write-Host "Pronto. Abra o Docker Desktop uma vez, aguarde 'Engine running' e confirme com:" -ForegroundColor Green
Write-Host "    docker version"
Write-Host "Imagens e volumes (incluindo o PostgreSQL) ficam em $wslDataRoot."
