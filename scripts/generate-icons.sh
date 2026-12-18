#!/bin/sh
# Rasterizes the SVG app icons into the PNG sizes the manifest and iOS need.
# Uses macOS `sips` (no extra npm dependency). Re-run after editing the SVGs.
set -e
cd "$(dirname "$0")/../public/icons"
sips -s format png -z 192 192 icon.svg --out icon-192.png >/dev/null
sips -s format png -z 512 512 icon.svg --out icon-512.png >/dev/null
sips -s format png -z 180 180 icon.svg --out apple-touch-icon.png >/dev/null
sips -s format png -z 512 512 icon-maskable.svg --out icon-maskable-512.png >/dev/null
echo "Icons generated in public/icons"
