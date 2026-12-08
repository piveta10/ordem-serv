@echo off
chcp 65001 > nul
title Publicar no GitHub - Piveta Pinturas
cd /d "%~dp0"
set "REPO_URL=https://github.com/piveta10/ordem-serv.git"

echo ========================================================
echo    PIVETA PINTURAS - PUBLICAR NO GITHUB (Vercel atualiza)
echo ========================================================
echo.

where git >nul 2>nul
if errorlevel 1 (
    echo [AVISO] O Git nao foi encontrado neste computador.
    echo Instale em: https://git-scm.com/download/win e rode de novo.
    echo.
    pause
    exit /b
)

rem Nome e e-mail que aparecem no historico do GitHub (so na primeira vez)
git config --global user.name >nul 2>nul || git config --global user.name "Piveta Pinturas"
git config --global user.email >nul 2>nul || git config --global user.email "piveta10@users.noreply.github.com"

if not exist ".git" (
    echo Primeira vez neste computador: ligando a pasta ao repositorio do GitHub...
    git init -b main
    git remote add origin "%REPO_URL%"
    git fetch origin main
    if errorlevel 1 goto erro
    rem mantem o historico do GitHub e usa os arquivos desta pasta como versao nova
    git reset --soft origin/main
)

git remote set-url origin "%REPO_URL%"
git add -A
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm"') do set "DT=%%i"
git commit -m "Atualizacao do sistema %DT%"

echo.
echo Enviando para o GitHub...
git push -u origin main
if errorlevel 1 goto erro

echo.
echo ========================================================
echo   PROJETO ENVIADO COM SUCESSO!
echo   O site (ordem-servico-sigma.vercel.app) atualiza sozinho em 1 a 2 minutos.
echo ========================================================
echo.
pause
exit /b

:erro
echo.
echo [ERRO] Nao foi possivel enviar. Veja a mensagem acima.
echo Se pediu login, entre na conta do GitHub (piveta10) na janela que abriu e rode de novo.
echo.
pause
exit /b
