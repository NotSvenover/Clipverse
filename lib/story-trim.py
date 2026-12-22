import sys
from clipsai import AudioVideoFile, MediaEditor

source, start, end, destination = sys.argv[1:]
result = MediaEditor().trim(AudioVideoFile(source), float(start), float(end),
                            destination, video_codec="libx264", audio_codec="aac",
                            preset="veryfast", num_threads="4")
if not result:
    raise RuntimeError("Trim failed")
