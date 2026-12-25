#!/usr/bin/env bash
set -euo pipefail

tools_dir=$(realpath -m "${1:?Provide a writable tools directory}")
mkdir -p "$tools_dir/wood" "$tools_dir/config/blender/4.3/extensions/user_default"
cd "$tools_dir"

fetch() {
    local url=$1 destination=$2 checksum=$3
    if [[ ! -f "$destination" ]]; then
        curl -fL --retry 2 "$url" -o "$destination.partial"
        printf '%s  %s\n' "$checksum" "$destination.partial" | sha256sum --check
        mv "$destination.partial" "$destination"
    else
        printf '%s  %s\n' "$checksum" "$destination" | sha256sum --check
    fi
}

fetch 'https://codeload.github.com/makehumancommunity/mpfb2/zip/refs/tags/v2.0.18' mpfb2-v2.0.18.zip ada7c4ff11e79cf6ed9b441bccabc52c9359f2848b988f66e89c14c30b21fed7
unzip -qo mpfb2-v2.0.18.zip
ln -sfn "$tools_dir/mpfb2-2.0.18/src/mpfb" config/blender/4.3/extensions/user_default/mpfb

wood='https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/wood_table_001/wood_table_001'
fetch "${wood}_diff_1k.jpg" wood/diff.jpg 460dd08d240f4a1f02982415048c3c5c200f385db212da18dc7e2df68bf4d0be
fetch "${wood}_nor_gl_1k.jpg" wood/normal.jpg 9bf7ddf5721e225c20290f1772ae37f9bdfd49658f6d458259eb794e2149d3cf
fetch "${wood}_rough_1k.jpg" wood/rough.jpg a2ca9ae89dfe7b8e2e5e92f0aa43467845417de8a50205b5852ef0d57c7624f9
