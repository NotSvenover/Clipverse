"""Restrict the local yt-dlp process for individual public videos."""
import ipaddress
import sys
from urllib.parse import urlsplit

DOMAINS = {
    'YouTube': ('youtube.com', 'youtube-nocookie.com', 'youtu.be', 'googlevideo.com',
                'ytimg.com', 'youtubei.googleapis.com', 'ggpht.com'),
    'TikTok': ('tiktok.com', 'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokcdn-eu.com',
               'tiktokv.com', 'tiktokv.us', 'tiktokv.eu', 'byteoversea.com',
               'ibytedtos.com', 'muscdn.com', 'musical.ly'),
}


def check_host(platform, host, port):
    if isinstance(host, bytes):
        host = host.decode('ascii')
    host = (host or '').lower()
    if str(port) != '443' or not any(host == d or host.endswith('.' + d) for d in DOMAINS[platform]):
        raise PermissionError('Onbekende bestemming voor deze videobron.')


def guard(platform, event, args):
    if event == 'urllib.Request':
        target = urlsplit(args[0])
        if target.scheme != 'https' or target.username is not None or target.password is not None:
            raise PermissionError('Onveilige doorverwijzing.')
        check_host(platform, target.hostname, target.port if target.port is not None else 443)
    elif event == 'http.client.connect':
        check_host(platform, args[1], args[2])
    elif event == 'socket.getaddrinfo':
        check_host(platform, args[0], args[1])
    elif event == 'socket.connect':
        address = args[1]
        if not isinstance(address, tuple) or address[1] != 443:
            raise PermissionError('Onveilige verbinding.')
        ip = ipaddress.ip_address(address[0])
        if not ip.is_global or ip.is_multicast:
            raise PermissionError('Niet-openbare bestemming.')


if __name__ == '__main__':
    provider = sys.argv.pop(1)
    if provider not in DOMAINS:
        raise ValueError('Onbekend platform.')
    sys.addaudithook(lambda event, args: guard(provider, event, args))
    import yt_dlp
    yt_dlp.main()

