# スタンプ切り出し

Windows用の単体アプリです。スタンプが格子状に並んだ画像をクリップボードから貼り付け、各マスをPNGに切り出します。Windows OCRで読み取った文字をファイル名候補にし、保存前に一覧で修正できます。

## ビルド

```powershell
dotnet publish .\StickerCutter\StickerCutter.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o .\StickerCutter\publish
```

`StickerCutter\publish\StickerCutter.exe` を起動してください。
