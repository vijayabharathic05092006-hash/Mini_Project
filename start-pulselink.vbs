Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell -WindowStyle Hidden -NoProfile -ExecutionPolicy Bypass -Command ""Get-NetTCPConnection -LocalPort 5000,5173 -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -gt 4 } | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }; Start-Process node -ArgumentList 'server.js' -WorkingDirectory 'C:\Users\vijay\Desktop\mini_project\server' -WindowStyle Hidden; Start-Process cmd -ArgumentList '/c npm run dev' -WorkingDirectory 'C:\Users\vijay\Desktop\mini_project\client' -WindowStyle Hidden""", 0, False
WScript.Sleep 3000
WshShell.Run "chrome.exe http://localhost:5173/", 1, False
