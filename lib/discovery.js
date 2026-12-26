const ingest = require('./ingest');

const unavailable = 'Gebruik de bronlink of upload een lokaal bronbestand waarvoor je toestemming hebt.';
const youtubeBase = 'https://www.googleapis.com/youtube/v3/';
const tiktokTrends = 'https://ads.tiktok.com/creative/creativeCenter/trends/video';
const tiktokApi = 'https://business-api.tiktok.com/open_api/v1.3/discovery/';
const validId = {YouTube: /^[\w-]{11}$/, TikTok: /^\d{10,25}$/};
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const https = value => typeof value === 'string' && /^https:\/\//.test(value) ? value : null;
const count = value => /^(0|[1-9]\d*)$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;

function key(platform, id) { return platform + ':' + id; }

function identity(input) {
  const match = ingest.recognize(input);
  const url = new URL(match.url);
  if (['clip','vod'].includes(match.kind)) return {...match,id:match.kind+'-'+url.pathname.split('/').at(-1)};
  const id = match.platform === 'YouTube' && match.kind === 'video' ? url.searchParams.get('v') :
    match.platform === 'TikTok' && match.kind === 'video' ? url.pathname.split('/').at(-1) : null;
  if (!validId[match.platform]?.test(id || '')) throw Error('Gebruik een individuele YouTube- of TikTok-video of een clip of replay van Twitch of Kick.');
  return {...match, id};
}

function duration(value) {
  const parts = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value || '');
  return parts ? (+parts[1] || 0) * 3600 + (+parts[2] || 0) * 60 + (+parts[3] || 0) : null;
}

async function json(url, options = {}) {
  const response = await fetch(url, {...options, redirect:'error', signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('Provider antwoordde met HTTP ' + response.status + '.');
  return response.json();
}

function yt(endpoint, query, apiKey) {
  const url = new URL(endpoint, youtubeBase);
  url.search = new URLSearchParams(query);
  return json(url, {headers:{'X-Goog-Api-Key':apiKey}});
}

function youtubeVideo(item, ranking) {
  const {id, snippet:s = {}, statistics:stats = {}, contentDetails:c = {}, status = {}} = item;
  return {id, platform:'YouTube', url:'https://www.youtube.com/watch?v=' + id,
    title:s.title || '', topicText:s.description || '', creator:s.channelTitle || '',
    thumbnail:https(s.thumbnails?.high?.url || s.thumbnails?.default?.url),
    published:iso(s.publishedAt), duration:duration(c.duration), language:s.defaultAudioLanguage || s.defaultLanguage || null,
    views:count(stats.viewCount), likes:count(stats.likeCount), comments:count(stats.commentCount), measuredAt:new Date().toISOString(),
    preview:status.embeddable === false ? null : 'https://www.youtube-nocookie.com/embed/' + id,
    ranking, classification:duration(c.duration)>180?'YouTube-video':'YouTube-video · Shorts-status onbekend'};
}

async function youtube(query, apiKey) {
  const part = 'snippet,contentDetails,statistics,status';
  const regionCode = /^[A-Z]{2}$/.test(query.region || '') ? query.region : 'NL';
  const terms = [query.topic, query.creator].filter(Boolean).join(' ').slice(0,200);
  let result;
  let ranking = 'YouTube mostPopular · regionale lijst';
  if (terms) {
    ranking = 'YouTube-zoekvolgorde op relevantie';
    const filters = {part:'snippet', type:'video', maxResults:'50', regionCode, q:terms};
    if (query.youtubeLength !== 'all') filters.videoDuration = 'short';
    if (iso(query.from)) filters.publishedAfter = iso(query.from);
    if (/^\d{4}-\d{2}-\d{2}$/.test(query.to || '') && iso(query.to)) filters.publishedBefore = query.to + 'T23:59:59Z';
    const search = await yt('search', filters, apiKey);
    const ids = [...new Set(search.items?.map(item => item.id?.videoId).filter(id => validId.YouTube.test(id)) || [])];
    if (!ids.length) return [];
    result = await yt('videos', {part, id:ids.join(',')}, apiKey);
    const indexed = new Map((result.items || []).map(item => [item.id, item]));
    result.items = ids.map(id => indexed.get(id)).filter(Boolean);
  } else {
    result = await yt('videos', {part,chart:'mostPopular',maxResults:'50',regionCode}, apiKey);
  }
  return (result.items || []).filter(item => validId.YouTube.test(item.id) && item.snippet?.liveBroadcastContent !== 'live')
    .map(item => youtubeVideo(item, ranking)).filter(item => item.duration > 0 && (query.youtubeLength==='all'||item.duration <= 180));
}

async function twitchClips(q, credentials, parsePublication = iso, request = json) {
  const login = String(q.creator || '').trim().replace(/^@/,'').toLowerCase();
  if (!/^[a-z0-9_]{2,25}$/.test(login)) throw Error('Vul de Twitch-login in bij Maker.');
  async function helix(resource, params) {
    const url = new URL(resource,'https://api.twitch.tv/helix/');
    url.search = new URLSearchParams(params);
    try {
      const result = await request(url,{headers:{'Client-Id':credentials.clientId,Authorization:'Bearer '+credentials.token}});
      if (!Array.isArray(result.data)) throw Object.assign(Error('Onverwacht antwoord van Twitch.'),{code:'format'});
      return result.data;
    } catch (error) {
      error.stage = resource === 'users' ? 'kanaal' : 'clips';
      throw error;
    }
  }
  const [user] = await helix('users',{login});
  if (!user?.id) throw Object.assign(Error('Twitch-kanaal niet gevonden.'),{code:'not_found',stage:'kanaal'});
  const params = {broadcaster_id:user.id,first:'50'};
  if (iso(q.from)) params.started_at = iso(q.from);
  if (iso(q.endedAt)) params.ended_at = iso(q.endedAt);
  else if (iso(q.to)) params.ended_at = new Date(Date.parse(q.to)+86400000).toISOString();
  else if (params.started_at) params.ended_at = new Date().toISOString();
  if (params.ended_at && !params.started_at) params.started_at = '2016-01-01T00:00:00Z';
  const clips = await helix('clips',params);
  const measuredAt = new Date().toISOString();
  return clips.filter(c=>typeof c.id==='string' && /^[\w-]{1,150}$/.test(c.id)).map(c=>({
    platform:'Twitch',id:'clip-'+c.id,url:'https://clips.twitch.tv/'+c.id,
    title:c.title||'',creator:login,thumbnail:https(c.thumbnail_url),published:parsePublication(c.created_at),
    language:c.language||null,duration:Number.isFinite(c.duration)?c.duration:null,
    views:count(c.view_count),measuredAt,ranking:'Twitch Helix · kanaalclips op weergaven'
  }));
}

async function tiktok(config) {
  const url = new URL('video_list/',tiktokApi);
  url.search = new URLSearchParams({advertiser_id:config.advertiserId,discovery_type:'HASHTAG',
    hashtag_ids:JSON.stringify(config.hashtagIds),country_code:config.country,date_range:'7DAY'});
  const payload = await json(url,{headers:{'Access-Token':config.token}});
  if (payload.code !== 0 || !Array.isArray(payload.data?.list)) throw Error('TikTok gaf geen toegankelijke hashtagfeed terug.');
  const items = new Map();
  for (const group of payload.data.list) {
    for (const video of group.top_video_list || []) {
      const id = typeof video.video_id === 'string' ? video.video_id : null;
      if (!id || !validId.TikTok.test(id)) continue;
      let link;
      try { link = ingest.recognize(video.share_url); } catch { continue; }
      if (link.platform !== 'TikTok' || (link.kind === 'video' && identity(link.url).id !== id)) continue;
      if (items.has(id)) {
        items.get(id).topicText += ' ' + String(group.hashtag_name || '');
        continue;
      }
      items.set(id,{id,platform:'TikTok',url:link.url,title:'',creator:'',thumbnail:null,published:null,
        duration:null,language:null,views:null,topicText:String(group.hashtag_name || ''),
        preview:'https://www.tiktok.com/player/v1/'+id,
        ranking:'TikTok Discovery · hashtagvolgorde op weergaven, reacties, likes en deelacties'});
    }
  }
  const results = [...items.values()].slice(0,20);
  for (let offset=0; offset<results.length; offset+=5) {
    await Promise.all(results.slice(offset,offset+5).map(async item=>{
      try {await oembed(item);} catch { /* De officiële trendpositie blijft geldig zonder insluitmetadata. */ }
    }));
  }
  return results;
}

async function oembed(item) {
  const endpoint = new URL(item.platform === 'TikTok' ? 'https://www.tiktok.com/oembed' : 'https://www.youtube.com/oembed');
  endpoint.search = new URLSearchParams({url:item.url,format:'json'});
  const data = await json(endpoint);
  item.title = data.title || '';
  item.creator = data.author_name || '';
  item.thumbnail = https(data.thumbnail_url);
}

function metrics(item) {
  if(item.platform==='YouTube')return item;
  const age = (Date.parse(item.measuredAt) - Date.parse(item.published)) / 3600000;
  const viewsPerHour = age > 0 && Number.isFinite(item.views) ? item.views / age : null;
  const elapsed = (Date.parse(item.growth?.to) - Date.parse(item.growth?.from)) / 3600000;
  const growthPerHour = elapsed > 0 && Number.isFinite(item.growth?.views) ? item.growth.views / elapsed : null;
  const engagement=item.views>0&&[item.likes,item.comments].every(Number.isFinite)?100*(item.likes+item.comments)/item.views:null;
  return {...item,viewsPerHour,growthPerHour,engagement};
}

function filter(items, q) {
  const match = (text, term) => !term || String(text || '').toLowerCase().includes(String(term).toLowerCase().trim());
  const min = Number(q.min || 0), max = q.max ? Number(q.max) : Infinity;
  const thresholds = [['engagement','minEngagement'],['views','minViews'],['likes','minLikes'],['comments','minComments'],['reposts','minReposts'],['growthPerHour','minGrowth'],['viewsPerHour','minRate']];
  const results = items.map(metrics).filter(v => (!q.platform || v.platform === q.platform) &&
    (!q.maxViews||(Number.isFinite(v.views)&&v.views<=Number(q.maxViews))) && thresholds.every(([field,param])=>q[param]==null || q[param]==='' || (Number.isFinite(v[field]) && v[field]>=Number(q[param]))) &&
    match(v.title + ' ' + (v.topicText || ''), q.topic) && match(v.creator, v.platform==='Twitch'?String(q.creator||'').trim().replace(/^@/,''):q.creator) &&
    (!q.language || (q.language === 'unknown' ? !v.language : v.language?.toLowerCase().split('-')[0] === String(q.language).toLowerCase())) &&
    (!q.from || (v.published && v.published.slice(0,10) >= q.from)) &&
    (!q.to || (v.published && v.published.slice(0,10) <= q.to)) &&
    (!(q.min || q.max) || (Number.isFinite(v.duration) && v.duration >= min && v.duration <= max)));
  if (['engagement','published','views','likes','comments','reposts','viewsPerHour','growthPerHour','duration'].includes(q.sort)) {
    const value = item => q.sort==='published' ? Date.parse(item.published) : item[q.sort];
    results.sort((a,b)=>{
      const x=value(a), y=value(b);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return Number(Number.isFinite(y))-Number(Number.isFinite(x));
      return q.order==='asc' ? x-y : y-x;
    });
  }
  return results;
}

async function resolve(input, apiKey, signal) {
  const link = await ingest.resolveLink(input, signal);
  const match = identity(link.url);
  const short = match.platform === 'YouTube' && /\/shorts\//.test(new URL(String(input).match(/https?:\/\/[^\s]+/i)?.[0]||link.url).pathname);
  const url = short ? 'https://www.youtube.com/shorts/' + match.id : match.url;
  const item = {id:match.id, platform:match.platform, url, title:'', creator:'', thumbnail:null,
    published:null, duration:null, views:null, language:null, measuredAt:null, ranking:'Handmatig toegevoegd',
    preview:match.platform === 'TikTok' ? 'https://www.tiktok.com/player/v1/' + match.id :
      match.platform === 'YouTube' ? 'https://www.youtube-nocookie.com/embed/' + match.id : null};
  const notes = [];
  if (match.platform === 'YouTube' && apiKey) {
    try {
      const result = await yt('videos',{part:'snippet,contentDetails,statistics,status',id:match.id},apiKey);
      if (result.items?.[0]) Object.assign(item,youtubeVideo(result.items[0],item.ranking),{url});
    } catch { notes.push('YouTube Data API kon deze metadata niet ophalen.'); }
  }
  if (!item.title && item.preview) {
    try { await oembed(item); } catch { notes.push('Insluitmetadata is niet beschikbaar.'); }
  }
  item.importable = false;
  try {
    const {meta,raw} = await ingest.inspect(match.url,signal);
    item.title ||= meta.title === match.url ? '' : meta.title;
    item.creator ||= meta.creator;
    item.thumbnail ||= meta.thumbnail;
    item.duration ??= meta.duration;
    item.published ??= Number.isFinite(raw.timestamp) ? iso(new Date(raw.timestamp * 1000).toJSON()) : null;
    item.language ||= raw.language || null;
    item.likes ??= count(raw.like_count);
    item.comments ??= count(raw.comment_count);
    item.reposts ??= count(raw.repost_count);
    item.views ??= count(raw.view_count);
    if (item.views != null) item.measuredAt ||= new Date().toISOString();
    item.importable = ['video','replay'].includes(meta.liveStatus) && (Boolean(raw.url) ||
      Boolean(raw.formats?.some(format=>format.url&&!format.has_drm&&format.vcodec!=='none')));
    if (item.platform==='TikTok'&&!ingest.tiktokDownloadAvailable(raw)) {
      item.importable=false;
      notes.push('TikTok stelt voor deze post geen herkenbare downloadvariant beschikbaar die de platformmarkering kan behouden.');
    }
  } catch { notes.push('Automatische media-import is niet beschikbaar voor deze link. ' + unavailable); }
  if (!item.importable&&!notes.some(note=>note.includes(unavailable))) notes.push(unavailable);
  if (item.platform==='Kick') item.creator ||= new URL(item.url).pathname.split('/')[1];
  return metrics({...item, notes});
}

function register(app, {get,save,all}, twitch = {clientId:process.env.CLIPVERSE_TWITCH_CLIENT_ID,token:process.env.CLIPVERSE_TWITCH_ACCESS_TOKEN}) {
  const credentials=twitch;
  const apiKey = process.env.CLIPVERSE_YOUTUBE_API_KEY;
  const tik = {token:process.env.CLIPVERSE_TIKTOK_ACCESS_TOKEN,advertiserId:process.env.CLIPVERSE_TIKTOK_ADVERTISER_ID,
    hashtagIds:[...new Set((process.env.CLIPVERSE_TIKTOK_HASHTAG_IDS||'').split(',').map(id=>id.trim()).filter(id=>/^\d+$/.test(id)))].slice(0,10),
    country:/^[A-Z]{2}$/.test(process.env.CLIPVERSE_TIKTOK_COUNTRY || '')?process.env.CLIPVERSE_TIKTOK_COUNTRY:'NL'};
  const tikReady = tik.token && /^\d+$/.test(tik.advertiserId || '') && tik.hashtagIds.length;
  const baseProviders = {youtube:apiKey ? 'YouTube Data API ingesteld.' : 'YouTube-feed vereist een bestaande Data API-sleutel via CLIPVERSE_YOUTUBE_API_KEY bij het starten. Losse links werken zonder sleutel.',
    tiktok:tikReady?'TikTok Discovery API ingesteld. Datums, duur en cijfers verschijnen zodra openbare postmetadata die levert.':
      'TikTok-feed vereist bestaande Discovery-toegang met CLIPVERSE_TIKTOK_ACCESS_TOKEN, CLIPVERSE_TIKTOK_ADVERTISER_ID en CLIPVERSE_TIKTOK_HASHTAG_IDS. Gebruik anders Creative Center en plak postlinks.', tiktokTrends};
  app.get('/api/discovery', async (req,res) => {
  const providers={...baseProviders};
  const twitch=typeof credentials==='function'?await credentials():credentials;
  const twitchReady=Boolean(twitch.clientId&&twitch.token);
  providers.twitch=twitchReady?'Twitch · kies Twitch en vul een kanaallogin in bij Maker.':'Twitch · plak clips of replays. De kanaalfeed vereist een bestaande client-ID en toegangstoken.';
    const q = req.query, errors = [];
    const saved = all('discovery-link').map(link => {
      const recent = Date.now() - Date.parse(link.updated) < 29 * 86400000;
      if (recent) return link;
      const {id,platform,url,preview}=link.item;
      if (!link.item.measuredAt && !link.item.title && !link.item.anchor && !link.item.growth) return link;
      const reference={...link,item:{id,platform,url,preview,ranking:'Opgeslagen bronlink · metadata opnieuw ophalen'}};
      return reference;
    }).map(link => link.item);
    const fetchFeed = async (enabled, work, name, fallback) => {
      if (!enabled) return [];
      try { return await work(); }
      catch (error) { errors.push(name+' niet beschikbaar. '+error.message+' '+fallback); return []; }
    };
    const enableYoutube=!q.savedOnly && (!q.platform || q.platform==='YouTube') && apiKey;
    const [youtubeFeed,tiktokFeed,twitchFeed] = await Promise.all([
      fetchFeed(enableYoutube,()=>youtube(q,apiKey),'YouTube-feed',unavailable),
      fetchFeed(!q.savedOnly && (!q.platform || q.platform==='TikTok') && tikReady,()=>tiktok(tik),'TikTok-feed','Gebruik Creative Center of plak postlinks.'),
      fetchFeed(!q.savedOnly && q.platform==='Twitch' && twitchReady,()=>twitchClips(q,twitch),'Twitch-feed','Plak een losse cliplink.')
    ]);
    const items = new Map([...youtubeFeed,...tiktokFeed,...twitchFeed].map(item => [key(item.platform,item.id),item]));
    const ids = saved.filter(item=>item.platform==='YouTube'&&!items.has(key(item.platform,item.id))).map(item=>item.id).slice(0,50);
    const refreshed = await fetchFeed(apiKey&&(!q.platform||q.platform==='YouTube')&&ids.length,async ()=>{
      const result=await yt('videos',{part:'snippet,contentDetails,statistics,status',id:ids.join(',')},apiKey);
      return (result.items||[]).filter(item=>ids.includes(item.id)).map(item=>youtubeVideo(item,'Opgeslagen bronlink'));
    },'Opgeslagen YouTube-metadata',unavailable);
    const savedYouTube=new Map(refreshed.map(item=>[item.id,item]));
    for (const item of saved) {
      const id = key(item.platform,item.id);
      if (!items.has(id)) items.set(id,item.platform==='YouTube'&&savedYouTube.has(item.id)?{...savedYouTube.get(item.id),url:item.url}:item);
      else if (item.platform==='TikTok') {
        const feed=items.get(id);
        const available=Object.fromEntries(Object.entries(item).filter(([,value])=>value!=null&&value!==''));
        items.set(id,{...feed,...available,ranking:feed.ranking,topicText:feed.topicText});
      }
      if (item.growth && Date.now()-Date.parse(item.growth.from)<29*86400000) items.get(id).growth=item.growth;
      else delete items.get(id).growth;
    }
    res.json({providers,errors,items:filter([...items.values()],q),saved:saved.map(item => key(item.platform,item.id))});
  });
  app.post('/api/discovery/inspect', async (req,res) => {
    res.json(await resolve(req.body.url,apiKey,AbortSignal.timeout(15000)));
  });
  app.post('/api/discovery/save', async (req,res) => {
    if(req.body.referenceOnly===true){
      const {id,platform,url}=identity(req.body.url);
      const recordId=key(platform,id),record=get(recordId,'discovery-link');
      // Recording permission to store a local copy never confirms distribution.
      const local=req.body.authorized===true?{authorization:'user-confirmed',authorizationScope:'local-edit'}:{};
      if(record){
        if(local.authorization&&!record.item.authorization){
          const item={...record.item,...local};
          save('discovery-link',{...record,item,updated:new Date().toISOString()});
          return res.json(item);
        }
        return res.json(record.item);
      }
      const preview=platform==='YouTube'?'https://www.youtube-nocookie.com/embed/'+id:
        platform==='TikTok'?'https://www.tiktok.com/player/v1/'+id:
        platform==='Twitch'&&id.startsWith('clip-')?'https://clips.twitch.tv/embed?clip='+id.slice(5):null;
      const item={id,platform,url,preview,...local};
      save('discovery-link',{id:recordId,item,updated:new Date().toISOString()});
      return res.json(item);
    }
    const item = await resolve(req.body.url,apiKey,AbortSignal.timeout(15000));
    const id = key(item.platform,item.id), record = get(id,'discovery-link');
    const previous = Date.now()-Date.parse(record?.updated)<29*86400000 ? record.item : null;
    if (item.platform!=='YouTube' && item.views != null) {
      const anchor = previous?.anchor || (previous?.views != null ? {views:previous.views,at:previous.measuredAt} : null);
      const elapsed = anchor ? Date.parse(item.measuredAt) - Date.parse(anchor.at) : 0;
      if (elapsed >= 3600000 && elapsed <= 29 * 86400000) {
        item.growth = {views:item.views-anchor.views, from:anchor.at, to:item.measuredAt};
        item.anchor = {views:item.views,at:item.measuredAt};
      } else if (elapsed > 0 && elapsed < 3600000) {
        item.anchor = anchor;
        item.growth = previous.growth;
      }
    }
    const reference = item.platform === 'YouTube' && apiKey ?
      {id:item.id,platform:item.platform,url:item.url,preview:item.preview,
       ranking:'Opgeslagen bronlink · open voor actuele YouTube-metadata'} : item;
    save('discovery-link',{id,item:reference,updated:new Date().toISOString()});
    res.json(metrics(item));
  });
}

module.exports = {register,filter,identity,count,json,twitchClips};
