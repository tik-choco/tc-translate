[English](README.md) · [日本語](README.ja.md) · [中文](README.zh.md)

# TC Translate

OpenAI 互換の Chat Completions API を使う翻訳アプリです。画面は複数の言語に対応しています。上部バーでライトテーマとダークテーマを切り替えられ、選んだテーマは保存されます。

## Development

依存関係をインストールし、開発サーバーを起動します。

```sh
npm install
npm run dev
```

## Usage

翻訳先の言語を選び、テキストを貼り付けて翻訳します。Ctrl + Enter でも翻訳を開始できます。画像ボタンを使うか、入力欄に画像を貼り付けると、画像内の文字を読み取って翻訳できます。1 回のリクエストで、文体の異なる複数の訳文が表示されます。結果欄の「逆翻訳」で訳文を元の言語に戻し、意味が変わっていないか確認できます。

## Settings

設定画面で以下の項目を設定します。

- Base URL（例 `https://api.openai.com/v1`）
- API キー（ローカル LLM では省略可）
- モデル
- 画像認識モデル（画像内の文字を翻訳するときに使用）

アプリは `GET /models` でモデル ID を自動取得します。接続先が `/models` に対応していない場合は、代替のモデル候補を表示します。

設定はブラウザーのローカルストレージに保存されます。

## Interoperability with TC Storage

TC Storage と同じオリジンで利用すると、翻訳が完了するたびに、TC Storage の「TC Translate」フォルダーに Markdown ファイルとして表示されます。手動でエクスポートする必要はありません。

## Third-party data

漢字タブの音読み・訓読みデータは [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project) に基づいています。著作権は Electronic Dictionary Research and Development Group に帰属し、データは [EDRDG ライセンス](https://www.edrdg.org/edrdg/licence.html)（CC BY-SA 4.0）に基づいて利用・再配布されています。
