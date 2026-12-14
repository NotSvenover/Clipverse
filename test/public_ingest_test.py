import unittest

from lib.public_ingest import guard


class PublicMedia(unittest.TestCase):
    def test_allowed(self):
        guard('YouTube', 'urllib.Request', ('https://www.youtube.com/watch?v=abcdefghijk',))
        guard('YouTube', 'http.client.connect', (None, 'r1.googlevideo.com', 443))
        guard('TikTok', 'socket.getaddrinfo', ('v16.tiktokcdn.com', 443))
        guard('TikTok', 'socket.connect', (None, ('8.8.8.8', 443)))

    def test_rejected(self):
        for url in ('http://youtube.com/', 'https://youtube.com.attacker.invalid/',
                    'https://x@www.youtube.com/', 'https://www.youtube.com:81/',
                    'https://localhost/', 'https://127.0.0.1/'):
            with self.assertRaises(PermissionError):
                guard('YouTube', 'urllib.Request', (url,))
        for address in ('127.0.0.1', '::1', '169.254.169.254', '10.0.0.1', '::ffff:192.168.1.1'):
            with self.assertRaises(PermissionError):
                guard('TikTok', 'socket.connect', (None, (address, 443)))

