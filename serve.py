#!/usr/bin/env python3
"""
Lightweight local static server for Cluster Video Forge.
Works on macOS, Windows, and Linux using Python's built-in standard library.
"""

import http.server
import os
import socket
import sys
import threading
import webbrowser

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
NO_BROWSER = '--no-browser' in sys.argv
ROOT = os.path.dirname(os.path.abspath(__file__))


class ClusterHTTPHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.wasm': 'application/wasm',
        '.css': 'text/css',
        '.html': 'text/html; charset=utf-8',
        '.mp4': 'video/mp4',
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


def find_free_port(preferred):
    for p in range(preferred, preferred + 20):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(('127.0.0.1', p))
                return p
            except OSError:
                continue
    return preferred


if __name__ == '__main__':
    port = find_free_port(PORT)
    url = f'http://127.0.0.1:{port}/'
    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), ClusterHTTPHandler)
    print(f'Cluster Video Forge running at {url}')
    print('Press Ctrl+C to stop.')

    if not NO_BROWSER:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nShutting down.')
        server.server_close()
