Set sh = CreateObject("WScript.Shell")
sh.Run "cmd /c ""cd /d """"w:\Mehul Work\Scripts\DurgaSareesApp"""" && node sync_sql_accounting.js >> """"sync_accounting.log"""" 2>&1""", 0, False
