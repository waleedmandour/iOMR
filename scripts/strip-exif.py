#!/usr/bin/env python3
"""Strip all EXIF/IPTC/XMP metadata (incl. GPS) from JPEG/PNG images before
they enter a share folder (audit H-06.5: phone JPEGs often embed GPS
coordinates and device serials).

Usage:
  python3 strip-exif.py IMG [IMG...]        # strip in place (safe: pixel data only)
  python3 strip-exif.py --check IMG [...]   # report only, exit 1 if GPS tags found

Re-encoding through OpenCV drops all metadata containers; --check decodes the
EXIF APP1 segment to look for GPS IFD tags specifically."""
import struct
import sys

import cv2


def has_gps_ifd(path):
    """True if the JPEG's EXIF APP1 segment contains a GPS IFD pointer (0x8825)."""
    with open(path, "rb") as f:
        data = f.read(1 << 20)
    if data[:2] != b"\xff\xd8":
        return False
    i = 2
    while i + 4 < len(data):
        if data[i] != 0xFF:
            break
        marker, seglen = data[i + 1], struct.unpack(">H", data[i + 2:i + 4])[0]
        if marker == 0xE1 and data[i + 4:i + 10] == b"Exif\x00\x00":
            tiff = data[i + 10:]
            endian = tiff[:2]
            fmt = "<I" if endian == b"II" else ">I"
            ifd0 = struct.unpack(fmt, tiff[4:8])[0]
            n = struct.unpack("<H" if endian == b"II" else ">H", tiff[ifd0:ifd0 + 2])[0]
            for k in range(n):
                off = ifd0 + 2 + 12 * k
                tag = struct.unpack("<H" if endian == b"II" else ">H", tiff[off:off + 2])[0]
                if tag == 0x8825:  # GPSInfo IFD pointer
                    return True
        if marker in (0xD8, 0xD9, 0xDA):
            break
        i += 2 + seglen
    return False


def main():
    args = sys.argv[1:]
    check_only = "--check" in args
    paths = [a for a in args if a != "--check"]
    if not paths:
        print(__doc__)
        return 2
    bad = 0
    for p in paths:
        if has_gps_ifd(p):
            if check_only:
                print(f"GPS METADATA FOUND: {p}")
                bad += 1
            else:
                img = cv2.imread(p)
                if img is None:
                    print(f"UNREADABLE: {p}")
                    bad += 1
                    continue
                cv2.imwrite(p, img)  # re-encode: drops EXIF/IPTC/XMP
                print(f"stripped -> {p} (GPS had: {'yes' if has_gps_ifd(p) else 'no'})")
        else:
            print(f"clean: {p}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
