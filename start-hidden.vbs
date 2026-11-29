' MediaTube autostart launcher (hidden window): runs "npm run dev" (server :3002 + Vite client)
' Prepends ffmpeg dir to PATH so transcoding/thumbnails work regardless of shell env.
' Log: logs\dev-autostart.log
Set fso = CreateObject("Scripting.FileSystemObject")
Set ws = CreateObject("Wscript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
If Not fso.FolderExists(root & "\logs") Then fso.CreateFolder(root & "\logs")
ws.CurrentDirectory = root
ws.Run "cmd /c set ""PATH=C:\Program Files (x86)\ffmpeg\bin;%PATH%"" && npm run dev >> """ & root & "\logs\dev-autostart.log"" 2>&1", 0, False
