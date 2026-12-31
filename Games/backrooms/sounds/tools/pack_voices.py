"""Writes sounds/player_voices.js from the recordings in sounds/player.

Embedded, the voices of other players can be placed in the room even when the page is opened
from disk, where a browser gives no access to the samples of a separate file.
Run it again after changing a recording: python sounds/tools/pack_voices.py
"""
import base64
import json
from pathlib import Path

SOUNDS = Path(__file__).resolve().parent.parent
FOLDERS = ("", "breathing/")


def main():
    voices = {}
    for folder in FOLDERS:
        for path in sorted((SOUNDS / "player" / folder).glob("*.mp3")):
            voices[folder + path.stem] = base64.b64encode(path.read_bytes()).decode("ascii")
    text = "// Voices of the other players, written by sounds/tools/pack_voices.py.\nwindow.playerVoices = "
    (SOUNDS / "player_voices.js").write_text(text + json.dumps(voices, indent=2) + ";\n", encoding="utf-8")
    print(len(voices), "voices")


if __name__ == "__main__":
    main()
