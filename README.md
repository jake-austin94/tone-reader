# Tone Reader

Live at https://jake-austin94.github.io/tone-reader/

Reads emotion, pitch, spectrum, loudness, pace, inflection and hero word from a video, then exports a vertical or widescreen MP4 with it all on screen.

## Put it online (GitHub Pages)
1. Make a new repository on GitHub, for example `tone-reader`.
2. Upload everything in this folder, keeping the `js`, `fonts` and `models` folders as they are.
3. Go to Settings, then Pages. Choose "Deploy from a branch", then `main` and `/ (root)`.
4. After a minute or two it is live at `https://YOUR-NAME.github.io/tone-reader/`.

## Try it on your Mac first
Double-clicking `index.html` will not work, because browsers block apps opened that way. In Terminal, go to this folder and run `python3 -m http.server 8000`, then open `http://localhost:8000`.

## How each reading is made
- Pitch: YIN pitch tracking, 100 times a second, 70 to 615 Hz.
- Loudness: level in dBFS, where 0 is the loudest a file can hold.
- Spectrum: 18 bands from 100 Hz to 7.4 kHz.
- Pace: words per minute in each phrase. A `~` means it was estimated from syllables because there were no words.
- Inflection: whether pitch rose or fell over the last quarter of a second or so.
- Hero word: the word given the most push, from loudness, height, pitch movement and length.
- Emotion: written rules in `js/emotion.js` that combine the voice readings with your expression. It is an estimate of tone, not of what someone feels, so every label can be changed.

## Privacy
Your video and sound are processed in your browser and are not uploaded. The speech model (about 80 MB) and code libraries download from Hugging Face and jsDelivr. Google's face-tracking library may send usage statistics to Google. Live captions on camera use the browser's own speech service, which may send sound to Google or Apple.
