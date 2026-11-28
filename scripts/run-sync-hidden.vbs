' Called by Windows Task Scheduler; runs the note sync script without a console window.
Option Explicit

Dim fso, shell, scriptDir, repoRoot, command, exitCode
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
repoRoot = fso.GetParentFolderName(scriptDir)
shell.CurrentDirectory = repoRoot

command = "node """ & scriptDir & "\sync-notes.mjs"""
exitCode = shell.Run(command, 0, True)
WScript.Quit exitCode
