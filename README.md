# 食品管理アプリ — たべもの帳

バージョン 1.0.12。スマートフォン向けの食品在庫管理Webアプリです。

## 起動方法

1. `setup/windows-service/install-service.cmd` を初回のみ実行して、Windowsサービスを登録・起動します。
2. ブラウザーで `http://localhost:8000` を開きます。
3. スマートフォンから利用する場合は、ngrok の HTTPS 公開URLを開きます。

既にサービスが登録されている場合は、`setup/windows-service/update-service.cmd` を実行して新版を反映します。管理者権限が必要です。初回のOCR環境構築にはPythonとインターネット接続が必要です。

サービスの起動は setup/windows-service/start-service.cmd、停止は setup/windows-service/stop-service.cmd を実行します。登録解除は setup/windows-service/uninstall-service.cmd を実行します。アプリ本体のソースコードは削除されません。

## 機能

- バーコードの自動読み取り・PC上のZXing-C++による認識・手入力・商品データベース照合
- 一度確定した食品名をバーコードと関連付けて保存
- 期限のカメラ自動読み取り・自動ズーム・印字位置の自動検出（年月のみの場合は1日に換算）と手入力
- 食品写真1枚、食品名、任意の期限、数量（増減ボタン）、メモの登録・編集・削除
- 保管場所ごとの管理と、期限3日前からの通知・期限切れ一覧

## フォルダ構成

- app/: アプリ本体と動作テスト
- setup/windows-service/: Windowsサービス登録・解除用ファイル
- docs/: 仕様・設計資料

## ファイル構成

| ファイル | 役割 |
| --- | --- |
| `app/index.html` | 画面構成 |
| `app/style.css` | デザイン |
| `app/app.js` | 画面操作、カメラ、期限OCR、バーコード照合、在庫管理 |
| `app/server.cjs` | Web配信、商品データベース照会 |
| `setup/windows-service/install-service.cmd` | Windowsサービスの登録・起動スクリプト |
| `app/test.cjs` | 自動テスト。`node app/test.cjs` で実行 |

## データと利用上の注意

- 在庫情報とバーコードの記憶はブラウザーのローカルストレージに、写真は IndexedDB に保存します。ブラウザーのデータを削除すると登録内容も消えます。
- 期限の撮影画像は利用者のPC上のOCR処理に送信され、保存されません。外部の商品検索サービス Open Food Facts には照会用のバーコードだけを送ります。未登録の商品は食品名を手入力してください。
- 期限OCRはPC上のPaddleOCRモデル（RapidOCR／PP-OCRv6）を優先し、利用できない場合はTesseract.jsで読み取ります。認識結果を現物と照合してください。
- アプリを閉じている間の通知、端末間同期、クラウドバックアップは未対応です。
- 商品データ出典：[Open Food Facts](https://world.openfoodfacts.org/)（ODbL）。
