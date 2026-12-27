[English](README.md) · [日本語](README.ja.md) · [中文](README.zh.md)

# TC Translate

OpenAI 互換の Chat Completions API を使う翻訳アプリです。画面は複数の言語に対応しています。上部バーでライトテーマとダークテーマを切り替えられ、選んだテーマは保存されます。

## Development

依存関係をインストールし、開発サーバーを起動します。

```sh
npm install
npm run dev
```

AI の部屋、MCP の部屋、保存は、`@tik-choco/mistseed`（0.4.3）が用意する 1 つの P2P ノードを共有します。mistseed と、組になる mistai、mistlib、mistlib-web、mistlib-mcp は、公開するサイトも含めて版を固定しています。更新するときは、まとめて上げてください。それぞれが固定した版で 1 つだけ入っているかは、`npm run check:mist` で確かめられます。エンジンを手元で開発する方法は `.env.example`、実際のブラウザーを使った確認は [interop/mistseed](interop/mistseed/README.md) を参照してください。

## Usage

翻訳エンジンを設定せずに、[オフラインの翻訳サンプル](https://tik-choco.github.io/tc-translate/?sample=1)を確認できます。

翻訳先の言語を選び、テキストを貼り付けて翻訳します。Ctrl + Enter でも翻訳を開始できます。画像ボタンを使うか、入力欄に画像を貼り付けると、画像内の文字を読み取って翻訳できます。1 回のリクエストで、文体の異なる複数の訳文が表示されます。結果欄の「逆翻訳」で訳文を元の言語に戻し、意味が変わっていないか確認できます。

- [返信](https://tik-choco.github.io/tc-translate/#reply)では、受け取ったメッセージを翻訳し、相手の言語で返信を書けます。
- [漢字](https://tik-choco.github.io/tc-translate/#kanji)では、日本語と中国語の漢字を読み付きで見比べられます。
- [文字起こし](https://tik-choco.github.io/tc-translate/#transcribe)では、マイクで拾った音声をリアルタイムで文字に起こし、必要に応じて同時翻訳もできます。

## Settings

セットアップガイドで案内される設定画面から LLM Network の共有ルームに参加すると、自分の API キーがなくても翻訳できます。

翻訳エンジンが未設定の場合は、チャットモデルが保存されている接続を再利用できます。他の tc アプリと共有している接続や AI Network のルームも対象です。初めてルームに参加したり、モデルを選んだりするには設定を開きます。

API に直接接続する場合は、設定画面で以下の項目を設定します。

- Base URL（例 `https://api.openai.com/v1`）
- API キー（ローカル LLM では省略可）
- モデル
- 画像認識モデル（画像内の文字を翻訳するときに使用）

アプリは `GET /models` でモデル ID を自動取得します。接続先が `/models` に対応していない場合は、代替のモデル候補を表示します。

設定はブラウザーのローカルストレージに保存されます。

## 翻訳リクエストの送信先

直接 API に接続すると、ブラウザーは設定した API 事業者に文章を送ります。LLM Network のルームを使うと、リクエストは P2P でモデルを提供するほかの参加者に届きます。その参加者が選んだ AI 事業者（国外の場合もあります）に転送されることがあります。TikChoco は翻訳ルームの運営や提供者の管理を行わず、翻訳の入力を受信・中継・保存しません。機密情報や個人情報の送信は避けるか、信頼できるルームや自分の API を使ってください。ルーム経由では、停止しても手元の端末が結果を待たなくなるだけで、提供者側で処理が続くことがあります。

ルームに接続する際は、TikChoco の固定の配布先から公開 Nostr リレーの一覧を取得します。公開リレーはピアの発見と接続の調整に使われます。WebRTC の接続確立には公開 STUN サーバーが使われることがあります。翻訳リクエストはピア接続を通じてルームの参加者に届きます。

## Interoperability with TC Storage

TC Storage と同じオリジンで利用すると、翻訳が完了するたびに、TC Storage の「TC Translate」フォルダーに Markdown ファイルとして表示されます。手動でエクスポートする必要はありません。

## Third-party data

漢字タブの音読み・訓読みデータは [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) に基づいています。著作権は Electronic Dictionary Research and Development Group に帰属し、データは [EDRDG ライセンス](https://www.edrdg.org/edrdg/licence.html)（CC BY-SA 4.0）に基づいて利用・再配布されています。
