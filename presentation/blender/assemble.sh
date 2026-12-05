#!/bin/bash
# Assemble les images finales (renders/frames/final/f_####.jpg) en vidéos H.264 yuv420p 25 fps,
# avec une piste audio silencieuse AAC 44,1 kHz stéréo (pour concaténer avec l'intro, qui a du son).
#   bash presentation/blender/assemble.sh
set -euo pipefail
P="$(cd "$(dirname "$0")/.." && pwd)"
R="$P/renders"
FR="$R/frames/final/f_%04d.jpg"
INTRO="$P/../MPEG-4 movie.mp4"
OUT="$R/finals"
mkdir -p "$OUT"
V="-c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -r 25"
A="-c:a aac -b:a 128k -ar 44100 -ac 2"
SIL="-f lavfi -i anullsrc=r=44100:cl=stereo"

enc() {  # $1 start frame, $2 nb frames, $3 sortie, $4 filtre vidéo
  ffmpeg -loglevel error -y -framerate 25 -start_number "$1" -i "$FR" $SIL \
    -frames:v "$2" -vf "$4" $V $A -shortest -movflags +faststart "$OUT/$3"
}
# l'acte 1 part du noir (fondu d'1 s) pour enchaîner sur le logo de l'intro
enc 1    750  act1_probleme.mp4        "fade=t=in:st=0:d=1"
enc 751  1500 act2_fonctionnement.mp4  "null"
enc 2251 1500 act3_resultats.mp4       "null"
enc 1    3750 amont_pitch_full.mp4     "fade=t=in:st=0:d=1"

# intro fournie (non modifiée) + les 150 s, réencodés ensemble
ffmpeg -loglevel error -y -i "$INTRO" -i "$OUT/amont_pitch_full.mp4" -filter_complex \
  "[0:v]fps=25,scale=1920:1080,setsar=1,format=yuv420p[v0];[1:v]setsar=1,format=yuv420p[v1];\
[0:a]aresample=44100,aformat=channel_layouts=stereo[a0];[1:a]aresample=44100,aformat=channel_layouts=stereo[a1];\
[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]" \
  -map "[v]" -map "[a]" $V $A -movflags +faststart "$OUT/amont_presentation_3min.mp4"

for f in "$OUT"/*.mp4; do
  printf '%s  ' "$(basename "$f")"
  ffprobe -v error -show_entries format=duration -of csv=p=0 "$f"
done
