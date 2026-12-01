@echo off
if not defined RGHS_DATA set "RGHS_DATA=%~dp0backend\data"
if not exist "%RGHS_DATA%\ai-monitor" mkdir "%RGHS_DATA%\ai-monitor"
explorer "%RGHS_DATA%\ai-monitor"
