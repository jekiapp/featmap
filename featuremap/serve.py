#!/usr/bin/env python3
"""Static server for the mockups, plus one write: PUT of the featuremap's JSON file.

Reading works as with `python3 -m http.server`. Saving is accepted only from this machine, from
a page this server served, and only for featuremap/map.json.

Usage: serve.py PORT [DIRECTORY]
"""
import functools
import json
import os
import socket
import sys
import tempfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

MAP_PATH = '/featuremap/map.json'
MAX_BYTES = 5 * 1024 * 1024
LOOPBACK = {'127.0.0.1', '::1', '::ffff:127.0.0.1'}
LOCAL_NAMES = {'localhost', '127.0.0.1', '[::1]'}


class Handler(SimpleHTTPRequestHandler):
    def do_PUT(self):
        if self.path != MAP_PATH:
            return self.send_error(404)
        host = self.headers.get('Host', '')
        # The Host and Origin checks stop other web pages from writing through the browser.
        if (self.client_address[0] not in LOOPBACK
                or host.rsplit(':', 1)[0] not in LOCAL_NAMES
                or self.headers.get('Origin') != f'http://{host}'
                or self.headers.get('Content-Type') != 'application/json'):
            return self.send_error(403)
        try:
            length = int(self.headers.get('Content-Length', ''))
        except ValueError:
            return self.send_error(411)
        if not 0 < length <= MAX_BYTES:
            return self.send_error(413)
        body = self.rfile.read(length)
        try:
            data = json.loads(body)
            if not isinstance(data['text'], str) or not isinstance(data['children'], list):
                raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.send_error(400, 'Not a map')

        target = os.path.join(self.directory, MAP_PATH.lstrip('/'))
        handle, temp = tempfile.mkstemp(dir=os.path.dirname(target), suffix='.tmp')
        with os.fdopen(handle, 'wb') as file:
            file.write(body)
        os.chmod(temp, 0o644)
        os.replace(temp, target)  # never leaves a half-written map
        self.send_response(204)
        self.end_headers()


class Server(ThreadingHTTPServer):
    address_family = socket.AF_INET6  # serves IPv4 too, see server_bind

    def server_bind(self):
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        super().server_bind()


if __name__ == '__main__':
    port = int(sys.argv[1])
    directory = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else '.')
    Server(('::', port), functools.partial(Handler, directory=directory)).serve_forever()
