const {identity, count, twitchClips} = require('./discovery');

const hour = 3600000;
const maxAge = 7 * 24 * hour;
const categories = ['Streams', 'Films', 'Series'];
// Profile handles are pinned to channel IDs. Search terms never supply author names.
const streamChannels = {
  KaiCenatLive:'UCvCfpQXRXdJdL07pzTIA6Cw', Jynxzi:'UCjiXtODGCCulmhwypZAWSag',
  LacyHimself:'UCeoZXkaJDtdTHafgoZeDcAA', StableRonaldoLive:'UCLldJScHWCtsFlfanYXS8nQ',
  FanumLive:'UCP45EebTGl1ISj2DX33A2Rg', IShowSpeed:'UCWsDFcIhY2DBi3GB5uykGXA',
  JasonTheWeenie:'UCxoKaKMzulp6sfQGOhNJnzQ',
  tarik:'UCTbtlMEiBfs0zZLQyJzR0Uw', shroud:'UCoz3Kpu5lv-ALhR4h9bDvcw',
  xQcOW:'UCmDTrq0LNgPodDOFZiSbsww', HasanAbi:'UCtoaZpBnrd0lhycxYJ4MNOQ'
};
const channels = {...streamChannels, Friends:'UCijVIIfFzspulKc7yWA2Qhg',
  TheRookieABC:'UCRLqfW9W1iu9e4rOIbDO4tQ', Marvel:'UCvC4D8onUfXzvjTOM-dBfEA'};
const names=['Kai Cenat','Jynxzi','Lacy','Lazy','StableRonaldo','Fanum','IShowSpeed','Marlon','Juan','JasonTheWeen'];
const shows=['The Rookie','Suits','Breaking Bad','Stranger Things','Friends','Wednesday','Game of Thrones','The Office'];
const queries=[
 ...names.map(term=>({term,group:'Streams',suffix:'stream clip'})),
 ...shows.map(term=>({term,group:'Series',suffix:'episode scene'})),
 {term:'Marvel',group:'Films',suffix:'movie scene'},
 {term:'Marvel',group:'Series',suffix:'series episode scene'}
];
const compact=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const sources = {
  YouTube: {
    Streams: [...Object.keys(streamChannels), 'Ludwig', 'CaseOh', 'Valkyrae'],
    Films: ['MOVIECLIPS', 'UniversalPictures', 'SonyPictures', 'LionsgateMovies', 'ParamountMovies', 'WarnerBros', '20thCenturyStudios'],
    Series: ['TheOffice', 'BrooklynNineNineOfficial', 'TheWalkingDead', 'HBO', 'NBC', 'FXNetworks', 'Friends', 'TheRookieABC'],
    Mixed: ['Netflix', 'PrimeVideo', 'Peacock', 'Marvel']
  },
  TikTok: {
    Streams: ['ishowspeed', 'kaicenat', 'ludwig', 'caseohgames', 'valkyrae'],
    Films: ['movieclips', 'universalpics', 'sonypictures', 'paramountpics'],
    Series: ['theoffice', 'brooklyn99', 'hbo', 'nbc', 'friends'],
    Mixed: ['netflix', 'primevideo', 'peacock', 'marvel']
  }
};

const excluded = /\b(?:trailers?|teasers?|sneak peek|first look|behind the scenes|blooper[s]?|outtake[s]?|making of|red carpet|cast interview|press tour|full (?:movie|episode)|official (?:promo|announcement)|watch now|coming soon|now streaming|in theaters|only in cinemas|sponsored by|paid partnership|(?:use|gebruik) (?:my |mijn |de )?(?:promo ?|kortings)?code|repost(?:ed)?|fan edit|fanmade|amv|giveaway|merch drop)\b|(?:^|\s)#(?:ad|spon|sponsored|trailer|teaser|repost|reclame|advertentie)\b/i;
const interruption = /\b(?:stand by|stream starting soon|technical difficulties|be right back|commercial break|reclameblok)\b/i;
const scene = /\b(?:scene|scène|excerpt|fragment|movie clip|film clip|episode clip|series clip|episode|s\d{1,2}e\d{1,2}|season \d+|deleted scene)\b/i;
const stream = /\b(?:live\s?stream\w*|stream(?:er|ing)?|react(?:s|ion|ing)?|gaming|gameplay|speedrun|twitch|kick streamer|irl stream|clutch|ranked|fortnite|roblox|minecraft|gta|valorant|warzone|marathon|elden ring|rage quit)\b/i;
const series = /\b(?:episode|s\d{1,2}e\d{1,2}|season \d+|the rookie|suits|breaking bad|friends|wednesday|game of thrones|the office|brooklyn nine.nine|the walking dead|abbott elementary|stranger things|bridgerton|one piece|black mirror|the white lotus|heated rivalry|helluva boss|st[. ]+denis medical)\b/i;
const film = /\b(?:film|movie|feature film|movieclips)\b/i;
const sports = /\b(?:boxing|fury joshua|tyson fury|anthony joshua|ringside|majority decision|nfl|nba|mlb|wwe|ufc)\b/i;
const generalTag = /^(?:netflix|prime video|amazon prime video|hbo|nbc|peacock)(?: (?:films?|movies?|series|clips?|trailer|teaser|shorts|full episode))?$/i;
const dedicatedSeries = /^(?:theoffice|brooklyn99|brooklynninenineofficial|thewalkingdead|friends|therookieabc)$/i;

function classify(group, handle, title, description = '', tags = []) {
  if (!title || /\b(?:sponsored|paid promotion|affiliate link|discount code|promo code|advertisement)\b/i.test([title,description].join(" ")) || excluded.test(title) || interruption.test(title) ||
      /(?:^|\s)#(?:ad|spon|sponsored|reclame|advertentie|trailer|teaser|repost)\b|\b(?:paid partnership|sponsored by|betaalde samenwerking)\b/i.test(description)) return null;
  const opening = description.split(/\n\s*(?:about (?:netflix|prime video|peacock|nbc|hbo):|[??]?\s*subscribe|find nbc trailers)/i)[0].slice(0,900);
  const subject = [title, opening].join(' ').replace(/([a-z])([A-Z])/g,'$1 $2');
  const topicTags = tags.filter(tag=>!generalTag.test(tag)).join(' ');
  const context = subject + ' ' + topicTags;
  if (group === 'Streams') return !sports.test(subject) && (stream.test(context) || Object.hasOwn(streamChannels, handle) || /^(?:ishowspeed|kaicenat|caseohgames)$/i.test(handle)) ? group : null;
  if (sports.test(subject) || sports.test(topicTags)) return null;
  if (group === 'Films') return (/^movieclips$/i.test(handle) || scene.test(context) || /\b(?:movieclips|filmclip|movieclip)\b/i.test(context)) ? group : null;
  if (group === 'Series') return (dedicatedSeries.test(handle) || scene.test(context) && series.test(context)) ? group : null;
  if (scene.test(context)) {
    if (series.test(context)) return 'Series';
    if (film.test(context)) return 'Films';
  }
  return null;
}

function publication(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const ms = Date.parse(value);
  const day = Date.parse(value.slice(0, 10));
  if (!Number.isFinite(ms) || !Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== value.slice(0, 10)) return null;
  return new Date(ms).toISOString();
}

function recent(published, now) {
  const ms = Date.parse(publication(published) || '');
  return ms <= now && now - ms <= maxAge;
}

function timestamp(seconds) {
  const value = Number(seconds);
  return Number.isSafeInteger(value) && value > 0 && value <= 8640000000000 ? new Date(value * 1000).toJSON() : null;
}

function httpsUrl(value, host) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && (!host || url.hostname === host) ? url.href : null;
  } catch { return null; }
}

function sourceError(code, message) {
  return Object.assign(new Error(message), {code});
}

function failure(error) {
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'timeout';
  if (error.code === 'UND_ERR_CONNECT_TIMEOUT') return 'timeout';
  return ['rate_limit','outage','access','not_found','format','auth','budget'].includes(error.code)
    ? error.code : 'outage';
}

async function body(url, accept = 'text/html', headers = {}, signal, authenticated = false) {
  if (signal?.aborted) throw sourceError('budget', 'Controlebudget is verstreken.');
  const origin = new URL(url).origin;
  const allowed = new Set([origin]);
  if (origin === 'https://www.youtube.com') allowed.add('https://consent.youtube.com');
  let target = url;
  let redirects = 0;
  let retry = true;
  while (true) {
    try {
      const timeout = AbortSignal.timeout(6000);
      const response = await fetch(target, {
        headers:{accept,...headers}, cache:'no-store', redirect:'manual',
        signal:signal ? AbortSignal.any([signal, timeout]) : timeout
      });
      if ([301,302,303,307,308].includes(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        const next = location && new URL(location, target);
        if (authenticated || !next || !allowed.has(next.origin) || next.username || next.password || ++redirects > 3) {
          throw sourceError('access', 'Openbare bron verwijst door.');
        }
        target = next.href;
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        const code = response.status === 429 ? 'rate_limit' : response.status >= 500 ? 'outage' :
          response.status === 401 && authenticated ? 'auth' : response.status === 404 || response.status === 410 ? 'not_found' : 'access';
        throw sourceError(code, 'Openbare bron gaf geen gegevens terug.');
      }
      if (new URL(target).origin !== origin) {
        await response.body?.cancel();
        throw sourceError('access', 'Openbare gegevens vereisen toestemming.');
      }
      return await response.text();
    } catch (error) {
      if (!retry || signal?.aborted || !['outage','timeout'].includes(failure(error)) || !(error instanceof TypeError || error.code || error.name === 'TimeoutError' || error.name === 'AbortError')) throw error;
      retry = false;
      await new Promise(resolve=>setTimeout(resolve,250));
    }
  }
}

function parseJson(text) {
  try { return JSON.parse(text); }
  catch { throw sourceError('format', 'Openbare gegevens hebben een onbekend formaat.'); }
}

function script(html, id) {
  const match = html.match(new RegExp('<script\\b[^>]*\\bid="' + id + '"[^>]*>([\\s\\S]*?)</script>', 'i'));
  if (!match) throw sourceError('format','Openbare postgegevens ontbreken.');
  return parseJson(match[1]);
}

function shortsListing(html) {
  const channelId = html.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/)?.[1] ||
    html.match(/"channelMetadataRenderer":\{[^}]*?"externalId":"(UC[\w-]{22})"/)?.[1];
  const ids = [...new Set([...html.matchAll(/"url":"\/shorts\/([\w-]{11})"/g)].map(match=>match[1]))];
  if (!channelId) throw sourceError('format','Shorts-kanaalgegevens ontbreken.');
  if (!ids.length) {
    const raw = html.match(/\bytInitialData\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:<\/script>|\bvar\s)/)?.[1];
    const contents = raw && parseJson(raw).contents;
    const tabs = contents?.twoColumnBrowseResultsRenderer?.tabs;
    const shorts = Array.isArray(tabs) && tabs.map(tab=>tab?.tabRenderer).find(tab=>
      tab?.selected === true && /\/shorts\/?$/.test(tab.endpoint?.commandMetadata?.webCommandMetadata?.url || ''));
    const grid = shorts?.content?.richGridRenderer?.contents;
    if (!Array.isArray(grid) || grid.length !== 0) throw sourceError('format','Shorts-overzicht ontbreekt.');
  }
  return {channelId, ids};
}

function youtubePost(html, entry, now) {
  const raw = html.match(/\bytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\})\s*;\s*(?:<\/script>|\bvar\s)/)?.[1];
  if (!raw) throw sourceError('format','YouTube-spelergegevens ontbreken.');
  const player = parseJson(raw);
  if (['LOGIN_REQUIRED','AGE_CHECK_REQUIRED','CONTENT_CHECK_REQUIRED'].includes(player.playabilityStatus?.status)) {
    throw sourceError('access','YouTube vereist toegang of aanmelding voor deze spelergegevens.');
  }
  const video = player.videoDetails;
  const meta = player.microformat?.playerMicroformatRenderer;
  if (video?.videoId !== entry.id || (entry.term ? !video.author || !/^UC[\w-]{22}$/.test(video.channelId) : video.channelId !== entry.channelId) || meta?.externalVideoId !== entry.id ||
      player.playabilityStatus?.status !== 'OK' || player.playabilityStatus?.playableInEmbed === false ||
      video.isLive || video.isLiveContent || video.isUpcoming || !(video.isShortsEligible || meta.isShortsEligible) ||
      !(Number(video.lengthSeconds) > 0 && Number(video.lengthSeconds) <= 180)) return null;
  const published = publication(meta.publishDate);
  const category = classify(entry.group, entry.handle, video.title, video.shortDescription, video.keywords);
  if (!recent(published, now) || !category) return null;
  return {id:entry.id, platform:'YouTube', category, title:video.title, creator:video.author || '@' + entry.handle,
    url:'https://www.youtube.com/shorts/' + entry.id, source:entry.source,
    preview:'https://www.youtube-nocookie.com/embed/' + entry.id,
    thumbnail:httpsUrl(video.thumbnail?.thumbnails?.at(-1)?.url), published,
    views:count(video.viewCount ?? meta.viewCount), measuredAt:new Date(now).toISOString(), duration:Number(video.lengthSeconds)};
}

function tiktokListing(html, handle) {
  const state = script(html, '__FRONTITY_CONNECT_STATE__');
  const list = state.source?.data?.['/embed/@' + handle]?.videoList;
  if (!Array.isArray(list)) throw sourceError('format','Openbaar TikTok-profieloverzicht ontbreekt.');
  return [...new Set(list.filter(item=>item.authorUniqueId?.toLowerCase() === handle && item.privateItem !== true &&
    typeof item.id === 'string' && /^\d{10,25}$/.test(item.id)).map(item=>item.id))];
}

function tiktokPost(html, entry, now) {
  const state = script(html, '__UNIVERSAL_DATA_FOR_REHYDRATION__');
  const detail = state.__DEFAULT_SCOPE__?.['webapp.video-detail'];
  if (!detail) throw sourceError('format','TikTok-postgegevens ontbreken.');
  if (detail.statusCode != null && Number(detail.statusCode) !== 0) {
    throw sourceError('access','TikTok stelt deze postgegevens niet openbaar beschikbaar.');
  }
  const item = detail.itemInfo?.itemStruct;
  if (item?.id !== entry.id || item.author?.uniqueId?.toLowerCase() !== entry.handle ||
      item.privateItem || item.secret || item.imagePost || !(item.video?.duration > 0 && item.video.duration <= 180)) return null;
  const published = timestamp(item.createTime);
  const title = item.desc?.trim()?.split(/\s+#/)[0].trim();
  const category = classify(entry.group, entry.handle, title, item.desc);
  if (!recent(published, now) || !category) return null;
  return {id:entry.id, platform:'TikTok', category, title, creator:'@' + item.author.uniqueId,
    url:'https://www.tiktok.com/@' + entry.handle + '/video/' + entry.id, source:entry.source,
    preview:'https://www.tiktok.com/player/v1/' + entry.id, thumbnail:httpsUrl(item.video.cover),
    published, views:count(item.statsV2?.playCount ?? item.stats?.playCount), measuredAt:new Date(now).toISOString(),
    duration:item.video.duration};
}

async function limit(entries, concurrency, fn) {
  let index = 0;
  const results = new Array(entries.length);
  await Promise.all(Array.from({length:Math.min(concurrency, entries.length)}, async()=>{
    while (index < entries.length) {
      const current = index++;
      try { results[current] = {value:await fn(entries[current])}; }
      catch (error) { results[current] = {failed:true, code:failure(error),stage:error.stage}; }
    }
  }));
  return results;
}

function result(items, checks) {
  return {items, checks};
}

function searchEntries(html, query, source, yt){
  const pattern=yt ? /\/shorts\/([\w-]{11})\b/g : /\/@([\w.]{1,32})\/video\/(\d{10,25})\b/g;
  const entries=new Map();
  for(const [,first,second] of html.replace(/\\u002f/ig,'/').matchAll(pattern)){
    const id=yt?first:second;
    entries.set(id,{...query,id,source,handle:yt?'':first.toLowerCase()});
    if(entries.size===2)break;
  }
  if(!entries.size && !(yt && /"twoColumnSearchResultsRenderer"/.test(html))) throw sourceError('format','Openbaar zoekoverzicht ontbreekt.');
  return [...entries.values()];
}

async function profiles(platform, clock, report) {
  const isYouTube = platform === 'YouTube';
  const base = isYouTube ? 'https://www.youtube.com' : 'https://www.tiktok.com';
  const accounts = Object.entries(sources[platform]).flatMap(([group, handles])=>handles.map(handle=>({group,handle})));
  const signal = AbortSignal.timeout(55000);
  const checks = async (entries, concurrency, stage, run)=> (await limit(entries, concurrency, run)).map((check,i)=>({
    ...check, stage, source:entries[i].handle || entries[i].term, ...(entries[i].id?{id:entries[i].id}:{})
  }));
  const lists = await checks([...accounts,...(isYouTube ? queries : [])], 5, 'overzicht', async account=>{
    if(account.term){
      const source=base+(isYouTube?'/results?search_query=':'/search/video?q=')+
        encodeURIComponent(account.term+' '+account.suffix+(isYouTube?' #shorts':''));
      return searchEntries(await body(source,'text/html',{},signal),account,source,isYouTube);
    }
    const source = base + (isYouTube ? '/@' + account.handle + '/shorts' : '/embed/@' + account.handle);
    const html = await body(source,'text/html',{},signal);
    const listing = isYouTube ? shortsListing(html) : {ids:tiktokListing(html, account.handle)};
    if(isYouTube && channels[account.handle] && listing.channelId!==channels[account.handle])throw sourceError('format','Kanaal-ID gewijzigd.');
    let sampleSize = isYouTube ? 3 : 5;
    if (isYouTube && /^(?:movieclips|kaicenatlive|jynxzi)$/i.test(account.handle)) sampleSize = 6;
    if (isYouTube && /^(?:tarik|shroud|xqcow|hasanabi)$/i.test(account.handle)) sampleSize = 2;
    return listing.ids.slice(0, sampleSize).map(id=>({...account, id, source, channelId:listing.channelId}));
  });
  const pages=new Map();
  // Check one post from each source before spending the remaining budget on deeper samples.
  const groups = lists.map(check=>check.value || []);
  const candidates = Array.from({length:Math.max(0,...groups.map(group=>group.length))},(_,i)=>
    groups.map(group=>group[i]).filter(Boolean)).flat();
  const posts = await checks(candidates, 5, 'clip', async entry=>{
    const url = base + (isYouTube ? '/shorts/' + entry.id : '/@' + entry.handle + '/video/' + entry.id);
    if(!pages.has(url))pages.set(url,body(url,'text/html',{},signal));
    const html=await pages.get(url);
    const item=isYouTube ? youtubePost(html, entry, clock()) : tiktokPost(html, entry, clock());
    if(!item)return null;
    if(entry.term&&!compact(item.title).includes(compact(entry.term)))return null;
    if(entry.term==='Marvel' && entry.group==='Films' && !film.test(item.title))return null;
    report(item);
    return item;
  });
  return result(posts.map(check=>check.value).filter(Boolean), [...lists,...posts]);
}

function kickPost(clip, now, source) {
  const handle = clip.channel?.slug;
  const id = clip.id;
  const published = publication(clip.created_at);
  const media = httpsUrl(clip.video_url || clip.clip_url, 'clips.kick.com');
  if (typeof handle !== 'string' || !/^[\w-]{1,64}$/.test(handle) || typeof id !== 'string' || !/^clip_[\w-]{1,128}$/.test(id) ||
      /gambling|casino/i.test(clip.category?.parent_category || '') || !media || !new URL(media).pathname.split('/').includes(id) || clip.privacy !== 'public' || !recent(published, now) ||
      typeof clip.title !== 'string' || !/[\p{L}\p{N}]{2}/u.test(clip.title) || excluded.test(clip.title) || interruption.test(clip.title) ||
      !(clip.duration > 0 && clip.duration <= 180)) return null;
  const url = 'https://kick.com/' + handle + '/clips/' + id;
  return {platform:'Kick', id:'clip-' + id, category:'Streams', creator:clip.channel.username || handle,
    title:clip.title, published, url, source, preview:url, media,
    thumbnail:httpsUrl(clip.thumbnail_url), views:count(clip.views ?? clip.view_count),
    measuredAt:new Date(now).toISOString(), duration:clip.duration};
}

async function kick(clock) {
  const endpoints = [
    'https://kick.com/api/v2/clips?sort=date&time=week',
    'https://kick.com/api/v2/clips?sort=view&time=week',
    'https://kick.com/api/v2/clips?sort=view&time=day',
    ...['xqc','cuffem','maximilian_dood'].map(handle=>'https://kick.com/api/v2/channels/' + handle + '/clips?sort=date&time=week')
  ];
  const lists = await limit(endpoints, 3, async source=>{
    const {clips} = parseJson(await body(source, 'application/json'));
    if (!Array.isArray(clips)) throw sourceError('format','Kick-clipoverzicht ontbreekt.');
    return clips.slice(0, source.endsWith('time=day') ? 6 : source.includes('sort=view') ? 14 : 5).map(clip=>kickPost(clip, clock(), source)).filter(Boolean);
  });
  const candidates = new Map(lists.flatMap(check=>check.value || []).map(item=>[item.id,item]));
  const entries = [...candidates.values()];
  const posts = await limit(entries, 4, async ({media, ...item})=>{
    const [page, manifest] = await Promise.all([body(item.url), body(media, 'application/vnd.apple.mpegurl')]);
    if (!page.includes('<meta property="og:url" content="' + item.url + '"') || !manifest.startsWith('#EXTM3U')) return null;
    return item;
  });
  return result(posts.map(check=>check.value).filter(Boolean), [
    ...lists.map((check,i)=>({...check,stage:'overzicht',source:endpoints[i]})),
    ...posts.map((check,i)=>({...check,stage:'clip',source:entries[i].creator,id:entries[i].id}))
  ]);
}

function twitchConfig() {
  return {
    clientId:process.env.CLIPVERSE_TWITCH_CLIENT_ID?.trim(),
    token:process.env.CLIPVERSE_TWITCH_ACCESS_TOKEN?.trim()
  };
}

async function validateTwitch(credentials) {
  const validated = parseJson(await body('https://id.twitch.tv/oauth2/validate',
    'application/json', {Authorization:'Bearer ' + credentials.token}, undefined, true));
  if (validated.client_id !== credentials.clientId || !(validated.expires_in > 0)) {
    throw sourceError('auth','Client-ID komt niet overeen of het token is verlopen.');
  }
}

function helixRequest(url, {headers}) {
  return body(url,'application/json',headers,undefined,true).then(parseJson);
}

async function twitch(clock, credentials) {
  await validateTwitch(credentials);
  const now = clock();
  const accounts = ['kaicenat','jynxzi','lacy','stableronaldo','fanum','lirik','shroud','pokimane','caseoh_','hasanabi','tarik','papaplatte'];
  const checks = (await limit(accounts, 3, creator=>twitchClips({
    creator, from:new Date(now-maxAge).toISOString(), endedAt:new Date(now).toISOString()
  }, credentials, publication, helixRequest))).map((check,i)=>({...check,source:accounts[i],stage:check.stage || 'Helix'}));
  const items = checks.flatMap(check=>check.value || []).filter(item=>
    recent(item.published, clock()) && item.title && !excluded.test(item.title) && !interruption.test(item.title)
  ).map(item=>({...item, category:'Streams', source:'Twitch Helix',
    preview:'https://clips.twitch.tv/embed?clip=' + item.id.slice(5)}));
  return result(items, checks);
}

const sourceMessages = {
  missing:'Configuratie ontbreekt. Vul onder Twitch instellen de Client-ID en het client secret van je Twitch-app in.',
  ok:'Gecontroleerd.',
  empty:'Controle geslaagd. Geen recente clips bevestigd.',
  partial:'Een deel van de controles is mislukt.',
  rate_limit:'Verzoeklimiet bereikt. Probeer het later opnieuw.',
  outage:'Bron tijdelijk onbereikbaar. Probeer het later opnieuw.',
  timeout:'De bron reageerde te langzaam. Probeer het later opnieuw.',
  budget:'Deze controle kwam binnen de beschikbare tijd niet aan de beurt.',
  access:'De bron heeft openbare toegang geweigerd of doorverwezen.',
  not_found:'Openbare pagina of kanaal ontbreekt.',
  format:'Openbare gegevens ontbreken of hebben een onbekend formaat.',
  auth:'Twitch heeft de koppeling geweigerd. Controleer Client-ID en vervang zo nodig het toegangstoken.'
};

async function testTwitch(credentials) {
  if (!credentials.clientId || !credentials.token) return {status:'missing', message:sourceMessages.missing};
  try {
    await validateTwitch(credentials);
    const clips = await twitchClips({creator:'jynxzi'},credentials,publication,helixRequest);
    return {status:'ok', count:clips.length, message:'Helix is bereikbaar. Kanaal en clips ophalen is gelukt.'};
  } catch (error) {
    const status = failure(error);
    return {status,message:sourceMessages[status]};
  }
}

async function collect({clock = Date.now, report=()=>{}, credentials = twitchConfig()} = {}) {
  const loaders = {
    YouTube:()=>profiles('YouTube', clock, report),
    TikTok:()=>profiles('TikTok', clock, report),
    Kick:async()=>{
      const result=await kick(clock);
      result.items.forEach(report);
      return result;
    },
    Twitch:credentials.clientId && credentials.token ? ()=>twitch(clock, credentials) : null
  };
  const platforms = Object.keys(loaders);
  const results = await Promise.allSettled(platforms.map(platform=>loaders[platform]?.()));
  const items = [];
  const sources = {};
  const diagnostics = {};
  for (const [index, platform] of platforms.entries()) {
    const {value, reason} = results[index];
    const checks = value?.checks || [];
    const errors = checks.filter(check=>check.failed);
    const unique = new Map();
    for (const item of value?.items || []) if (!unique.has(item.id)) unique.set(item.id,item);
    const available = [...unique.values()];
    // An overview alone does not confirm availability when every clip check failed.
    const posts = checks.filter(check=>check.stage === 'clip');
    const success = checks.length > errors.length && (!posts.length || posts.some(check=>!check.failed));
    const causes = {};
    for (const error of errors) causes[error.code] = (causes[error.code] || 0) + 1;
    const code = !loaders[platform] ? 'missing' : reason ? failure(reason) :
      !success ? Object.keys(causes).sort((a,b)=>causes[b]-causes[a])[0] || 'outage' :
      errors.length ? 'partial' : available.length ? 'ok' : 'empty';
    items.push(...available);
    diagnostics[platform] = {status:code, count:available.length, checked:checks.length, succeeded:checks.length-errors.length,
      failed:errors.length, success, message:sourceMessages[code],
      failures:Object.entries(causes).map(([code,count])=>({code,count,message:sourceMessages[code]})),
      checks:checks.filter(check=>check.source).map(({source, stage, id, code, value})=>({
        source, stage, id, status:code || ((Array.isArray(value)?value.length:Boolean(value)) ? 'ok' : 'empty'),
        count:Array.isArray(value)?value.length:Number(Boolean(value))
      }))};
    if (code !== 'ok') sources[platform] = platform + ': ' + sourceMessages[code];
  }
  return {items, sources, diagnostics};
}

function hit(views) { return views >= 1e6 ? 2 : views >= 1e5 ? 1 : 0; }

function order(a,b) {
  return Date.parse(b.published) - Date.parse(a.published) || hit(b.views)-hit(a.views) ||
    (b.growthPerHour ?? -1) - (a.growthPerHour ?? -1) || (b.views ?? -1) - (a.views ?? -1) ||
    a.url.localeCompare(b.url);
}

function titleKey(title) {
  return title.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/#\S+/g,'').replace(/\b(?:official|movie|clip|shorts|repost|part|deel)\b/g,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function ageWindow(item, now) {
  const age = now-Date.parse(item.published);
  return age<=24*hour ? 24 : age<=72*hour ? 72 : 168;
}

function hasEngagement(item, now) {
  const age = (now-Date.parse(item.published))/hour;
  return item.views >= 1000 || item.growthPerHour >= 10000 ||
    (item.views >= 200 && age <= 24 && item.views/Math.max(age, 1/60) >= 2000);
}

const creatorKey = item=>item.category + ':' + item.creator.toLowerCase().replace(/^@/,'');

function rank(items, now, size = 24) {
  const ids = new Set(), titles = new Map();
  const unique = items.filter(item=>{
    if (!recent(item.published, now) || !categories.includes(item.category) || typeof item.title !== 'string' || typeof item.creator !== 'string' || !hasEngagement(item, now)) return false;
    try {
      const link = identity(item.url);
      return link.id === item.id && link.platform === item.platform;
    } catch { return false; }
  }).sort(order).filter(item=>{
    const id = item.platform + ':' + item.id;
    if (ids.has(id)) return false;
    ids.add(id);
    const title = titleKey(item.title);
    if (title.length < 16 || title.split(' ').length < 3) return true;
    const matches = titles.get(title) || [];
    if (matches.some(other=>other.category === item.category &&
        (other.creator.toLowerCase() === item.creator.toLowerCase() ||
          Number.isFinite(other.duration) && Number.isFinite(item.duration) && Math.abs(other.duration-item.duration)<=4))) return false;
    matches.push(item);
    titles.set(title,matches);
    return true;
  });
  const selected = new Set();
  const creators = new Map();
  function add(item) {
    const creator = creatorKey(item);
    if (selected.has(item) || (creators.get(creator) || 0) >= 4) return false;
    selected.add(item);
    creators.set(creator, (creators.get(creator) || 0) + 1);
    return true;
  }
  // Fill each freshness window before supplementing it with older clips.
  for (const window of [24,72,168]) {
    const eligible = unique.filter(item=>now-Date.parse(item.published)<=window*hour);
    for (const category of categories) {
      const quota = Math.floor(size/categories.length) - [...selected].filter(item=>item.category===category).length;
      let added = 0;
      for (const item of eligible.filter(item=>item.category===category)) {
        if (added >= quota || selected.size >= size) break;
        if (add(item)) added++;
      }
    }
    // Reserve room for categories with verified older posts.
    if (selected.size < size) {
      const reserved = categories.reduce((total, category)=>{
        const present = [...selected].filter(item=>item.category===category).length;
        const older = unique.filter(item=>item.category===category && now-Date.parse(item.published)>window*hour).length;
        return total + Math.min(Math.max(0, Math.floor(size/categories.length)-present),older);
      },0);
      for (const item of eligible) {
        if (selected.size >= size-reserved) break;
        add(item);
      }
    }
  }
  // Give a confirmed hit a slot within its own category and freshness window.
  for (const category of categories) {
    for (const window of [24,72,168]) {
      const shown = [...selected].filter(item=>item.category===category && ageWindow(item,now)===window);
      const replace = shown.sort(order).at(-1);
      const hitItem = unique.filter(item=>item.category===category && ageWindow(item,now)===window &&
        !selected.has(item) && hit(item.views) > Math.max(0,...shown.map(item=>hit(item.views))))
        .sort((a,b)=>hit(b.views)-hit(a.views)||order(a,b))[0];
      if (!replace || !hitItem) continue;
      const creator = creatorKey(hitItem);
      const replacedCreator = creatorKey(replace);
      if (creator !== replacedCreator && (creators.get(creator) || 0) >= 4) continue;
      selected.delete(replace);
      creators.set(replacedCreator,creators.get(replacedCreator)-1);
      add(hitItem);
    }
  }
  // Keep a slot for a verified native stream clip when Shorts fill the stream quota.
  for (const platform of ['Twitch','Kick']) {
    const streams = [...selected].filter(item=>item.category==='Streams');
    if (streams.some(item=>item.platform===platform)) continue;
    const candidate = unique.find(item=>item.platform===platform && item.category==='Streams' &&
      (creators.get(creatorKey(item)) || 0)<4);
    if (!candidate) continue;
    const replace = streams.sort(order).reverse().find(item=>streams.filter(other=>other.platform===item.platform).length>1);
    if (!replace) continue;
    selected.delete(replace);
    const creator = creatorKey(replace);
    creators.set(creator,creators.get(creator)-1);
    add(candidate);
  }
  return [...selected].sort(order);
}

function balanced(items,now){
  const pool=items.slice(), output=[], subjects=new Map(), counts=new Map();
  function subject(item){
    const text=compact(item.title);
    const topics=item.category==='Streams'?names:[...shows,'Marvel'];
    return topics.find(term=>text.includes(compact(term)))||compact(item.creator);
  }
  function score(item){
    const age=(now-Date.parse(item.published))/hour;
    return Math.log2(1+(item.views||0))+Math.log2(1+(item.growthPerHour||0)/1000)
      -age/8-12*(subjects.get(subject(item))||0);
  }
  const totals=new Map(categories.map(c=>[c,items.filter(i=>i.category===c).length]));
  const share=i=>(counts.get(i.category)||0)/totals.get(i.category);
  while(pool.length){
    const min=Math.min(...pool.map(share));
    const best=pool.filter(i=>share(i)===min).sort((a,b)=>score(b)-score(a)||order(a,b))[0];
    output.push(best);pool.splice(pool.indexOf(best),1);
    counts.set(best.category,(counts.get(best.category)||0)+1);
    subjects.set(subject(best),(subjects.get(subject(best))||0)+1);
  }
  return output;
}

function register(app, _dir, {clock = Date.now, retrieve = collect, getTwitch=twitchConfig, store} = {}) {
  const snapshot = store?.load();
  let cache = snapshot?.cache ? {...snapshot.cache, startedAt:0, newIds:[]} : null;
  let flight, pending=[];
  const seen = new Map(snapshot?.seen), lastSuccess = new Map(snapshot?.lastSuccess);
  const measurements = new Map();
  app.get('/api/viral/twitch/test', async(_req,res)=>{
    res.set('Cache-Control','no-store');
    res.json(await testTwitch(await getTwitch()));
  });
  async function refresh(mode){
    const now=clock();
    if(mode==='partial')return {items:flight?balanced(rank(pending,now,24),now):[]};
    const force=mode==='1';
    const interval=15*60000-(mode==='auto'?1000:0);
    const fetching = Boolean(flight) || !cache || now-cache.startedAt >= interval || force;
    if (!flight && fetching) {
      pending=[];
      flight = Promise.resolve().then(async()=>retrieve({credentials:await getTwitch(),clock,report:item=>pending.push(item)})).then(({items,sources = {},diagnostics = {}})=>{
        const at = clock();
        for (const [id, sample] of measurements) {
          if (at-sample.at > maxAge) measurements.delete(id);
        }
        for (const [id, published] of seen) if (at-published > maxAge) seen.delete(id);
        const updated = items.map(item=>{
          const id = item.platform + ':' + item.id;
          const previous = measurements.get(id);
          const measuredAt = Date.parse(item.measuredAt);
          let growthPerHour = null;
          if (Number.isSafeInteger(item.views) && measuredAt <= at && recent(item.published,at)) {
            const elapsed = measuredAt - (previous?.at ?? measuredAt);
            if (previous && elapsed >= 5*60000 && item.views >= previous.views) {
              growthPerHour = (item.views-previous.views)*hour/elapsed;
            }
            if (!previous || elapsed >= 5*60000 || item.views < previous.views) measurements.set(id,{at:measuredAt,views:item.views});
          }
          return {...item, growthPerHour, badge:hit(item.views) === 2 ? '1 miljoen+' : hit(item.views) === 1 ? '100.000+' :
            growthPerHour >= 10000 && at-Date.parse(item.published)<=24*hour ? 'Snel in opkomst' : null};
        });
        const retained = (cache?.items || []).filter(item=>
          (diagnostics[item.platform] ? diagnostics[item.platform].status !== 'ok' &&
            diagnostics[item.platform].status !== 'empty' : Boolean(sources[item.platform] || sources.feed)) &&
          recent(item.published,at));
        const merged = [...new Map([...retained.map(item=>({...item, retained:true})),...updated]
          .map(item=>[item.platform+':'+item.id,item])).values()];
        const ranked = balanced(rank(merged,at,96),at);
        const newIds = ranked.filter(item=>!item.retained && cache?.lastSuccessfulAt && !seen.has(item.platform+':'+item.id))
          .map(item=>item.platform+':'+item.id);
        for (const item of ranked) seen.set(item.platform+':'+item.id,Date.parse(item.published));
        for (const [platform, detail] of Object.entries(diagnostics)) {
          if (detail.success) lastSuccess.set(platform,at);
          detail.lastSuccessfulAt = lastSuccess.get(platform) ?? null;
        }
        const successful = Object.keys(diagnostics).length
          ? Object.values(diagnostics).some(detail=>detail.success)
          : !sources.feed && (items.length > 0 || !Object.keys(sources).length);
        cache = {items:merged, sources, diagnostics, at, startedAt:now, newIds,
          lastSuccessfulAt:successful ? at : cache?.lastSuccessfulAt ?? null, successful};
        if (successful) store?.save({cache,seen:[...seen],lastSuccess:[...lastSuccess]});
      }).catch(()=>{
        const diagnostics = Object.fromEntries(Object.entries(cache?.diagnostics || {}).map(([platform, detail])=>[
          platform,{...detail,status:'outage',message:sourceMessages.outage,count:0,checked:0,succeeded:0,
            failed:0,checks:[],failures:[],success:false}
        ]));
        cache = {...cache, items:(cache?.items || []).map(item=>({...item, retained:true})),
          sources:{feed:'Ophalen van openbare bronnen is mislukt.'}, diagnostics,
          at:clock(), startedAt:now, newIds:[], successful:false};
      }).finally(()=>{flight=null;pending=[];});
    }
    if (flight) await flight;
    const items = balanced(rank(cache.items, clock(),96),clock());
    const present = new Set(items.map(item=>item.platform+':'+item.id));
    const newIds = cache.newIds.filter(id=>present.has(id));
    const diagnostics = Object.fromEntries(Object.entries(cache.diagnostics).map(([platform, detail])=>{
      const shown = items.filter(item=>item.platform===platform);
      return [platform,{...detail, shown:shown.length, retained:shown.filter(item=>item.retained).length}];
    }));
    return {at:cache.at, lastSuccessfulAt:cache.lastSuccessfulAt ?? null, items,
      sources:cache.sources, diagnostics, refreshed:fetching,
      successful:cache.successful, newIds, added:newIds.length};
  }
  app.get('/api/viral',async(req,res)=>{
   res.set('Cache-Control','no-store');
   res.json(await refresh(req.query.partial==='1'?'partial':req.query.refresh));
  });
  return refresh;
}

module.exports = {balanced, searchEntries, register, collect, testTwitch, rank, publication, youtubePost, shortsListing, tiktokListing, tiktokPost, kickPost};
