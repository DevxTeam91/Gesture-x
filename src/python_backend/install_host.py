"""Register only the local unpacked extension, without changing older installations."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import winreg

HOST = 'com.gesturex.airmouse'


def unpacked_ids(root):
    # Windows Chromium hashes the UTF-16 path. CLI loaders may keep a final slash.
    for path in (str(root), str(root) + '\\'):
        digest = hashlib.sha256(path.encode('utf-16le')).hexdigest()[:32]
        yield ''.join(chr(97 + int(c, 16)) for c in digest)


def developer_ids(root, user_data):
    """Resolve IDs only for this exact unpacked checkout, never by display name."""
    target = os.path.normcase(os.path.realpath(root))
    ids = set(unpacked_ids(root))
    for filename in ('Secure Preferences', 'Preferences'):
        for file in user_data.glob('*/' + filename):
            try:
                data = json.loads(file.read_bytes())
                entries = data.get('extensions', {}).get('settings', {})
                for identifier, entry in entries.items():
                    path = entry.get('path')
                    if (isinstance(path, str) and os.path.isabs(path)
                            and re.fullmatch('[a-p]{32}', identifier)
                            and os.path.normcase(os.path.realpath(path)) == target):
                        ids.add(identifier)
            except (ValueError, OSError, AttributeError):
                continue
    return sorted(ids)


def install(extension_id=None):
    frozen = getattr(sys, 'frozen', False)
    folder = Path(sys.executable if frozen else __file__).resolve().parent
    root = folder / 'extension' if frozen else folder.parents[1]
    if not (root / 'manifest.json').is_file():
        raise ValueError('Missing Gesture X extension folder')
    if extension_id and not re.fullmatch('[a-p]{32}', extension_id):
        raise ValueError('Invalid Chrome extension ID')
    if extension_id:
        ids = [extension_id]
    elif frozen:
        ids = list(unpacked_ids(root))
    else:
        ids = developer_ids(root, Path(os.environ['LOCALAPPDATA'])/'Google'/'Chrome'/'User Data')
    # Local development builds and packaged installations both use the EXE.
    executable = folder / 'GestureXHost.exe' if frozen else root / 'dist' / 'GestureXHost.exe'
    if not executable.is_file():
        raise FileNotFoundError('Build GestureXHost.exe before registration')
    manifest = executable.with_name('airmouse.json')
    manifest.write_text(json.dumps({
        'name': HOST, 'description': 'Gesture X Air Mouse', 'type': 'stdio',
        'path': str(executable),
        'allowed_origins': ['chrome-extension://' + identifier + '/' for identifier in ids],
    }, indent=2), encoding='utf-8')
    key = r'Software\Google\Chrome\NativeMessagingHosts' + chr(92) + HOST
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as handle:
        winreg.SetValueEx(handle, '', 0, winreg.REG_SZ, str(manifest))
    print('Registered', manifest, ids)


if __name__ == '__main__':
    install(*sys.argv[1:])
