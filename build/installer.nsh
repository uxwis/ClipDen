!macro customInstall
  Push $0
  FileOpen $0 "$INSTDIR\resources\clipden-nsis" w
  FileClose $0
  Pop $0
!macroend
