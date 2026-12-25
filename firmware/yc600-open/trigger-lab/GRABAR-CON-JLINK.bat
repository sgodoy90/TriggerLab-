@echo off
setlocal
cd /d "%~dp0"
title Grabar firmware Trigger Lab

set "JL="
for /d %%D in ("%ProgramFiles%\SEGGER\JLink*") do if exist "%%~D\JLink.exe" set "JL=%%~D\JLink.exe"
if not defined JL for /d %%D in ("%ProgramFiles(x86)%\SEGGER\JLink*") do if exist "%%~D\JLink.exe" set "JL=%%~D\JLink.exe"
if not defined JL goto nojl

if not exist "%~dp0trigger-lab-completo.hex" goto nohex

echo.
echo  Trigger Lab - grabacion del firmware por J-Link
echo  ------------------------------------------------
echo  J-Link:  %JL%
echo  Archivo: trigger-lab-completo.hex (cargador USB + firmware)
echo.
echo  Esta grabacion por J-Link se hace UNA sola vez. Luego el
echo  firmware se actualiza por USB desde Trigger Lab Studio.
echo.
echo  Antes de seguir:
echo   - Fuente de 12 V DESCONECTADA (el J-Link alimenta la placa)
echo   - J-Link conectado al conector 1x4 (+ SWDIO SWCLK -)
echo   - Cierre J-Flash si esta abierto
echo.
pause

> "%TEMP%\yc600-grabar.jlink" echo h
>> "%TEMP%\yc600-grabar.jlink" echo mem32 0x4002201C 1
>> "%TEMP%\yc600-grabar.jlink" echo loadfile "%~dp0trigger-lab-completo.hex"
>> "%TEMP%\yc600-grabar.jlink" echo r
>> "%TEMP%\yc600-grabar.jlink" echo g
>> "%TEMP%\yc600-grabar.jlink" echo qc

"%JL%" -device STM32F030C8 -if SWD -speed 400 -autoconnect 1 -ExitOnError 1 -JLinkScriptFile "%~dp0yc600-swd.JLinkScript" -CommandFile "%TEMP%\yc600-grabar.jlink"
set "RC=%ERRORLEVEL%"
del "%TEMP%\yc600-grabar.jlink" >nul 2>&1

echo.
if not "%RC%"=="0" goto fallo
echo  ================================================
echo   LISTO. Desconecte el J-Link, apague y encienda
echo   el YC600. Desde ahora las actualizaciones se
echo   hacen por USB: Studio - Equipo - Actualizar
echo  ================================================
pause
exit /b 0

:fallo
echo  ERROR: no se pudo grabar (codigo %RC%).
echo  Si el YC600 tiene el firmware de fabrica, viene protegido y este
echo  archivo no lo desbloquea: use Trigger Lab Grabador.exe (carpeta dist).
echo  Si no, copie todo el texto de esta ventana y envielo.
pause
exit /b 1

:nojl
echo No se encontro JLink.exe dentro de Program Files\SEGGER.
pause
exit /b 1

:nohex
echo Falta trigger-lab-completo.hex junto a este archivo.
pause
exit /b 1
