@echo off
chcp 65001 >nul
title Supply Chain (local)
cd /d "%~dp0"
rem Uso local, so neste computador. Feche esta janela para desligar.
start "" http://localhost:3021/
python app.py
if errorlevel 1 (
  echo.
  echo O sistema foi encerrado com erro. Veja a mensagem acima.
  pause
)
