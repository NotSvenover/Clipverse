// Use the same editable render settings for analysis and manual preset changes.
// Never overwrite the user's transcript, opening text, cuts or review status.
function define(label,description,settings){
 return {label,description,settings:{
  outputRatio:'9:16',layout:'viral',blur:22,captionFont:'Arial',
  captionStyle:'bold',captionSize:76,captionOutline:7,captionBottom:0,
  color:'FFFFFF',accent:'DFCC4C',wordsPerGroup:5,emphasis:true,normalizeAudio:true,denoise:false,...settings
 }};
}
const {claughCaptions}=require('./short-captions');
const presets={
 'viral-streamer':define('CLAUGH','Facecam boven, gameplay onder. Bij twijfel blijft het hele beeld zichtbaar.',{
  gameTop:false,gameZoom:1.32,wideBackdrop:'ink',...claughCaptions,titlePoster:true,titleStyle:'vault',titleTint:'claugh',titlePlacement:'overlay',titleY:768
 }),
 speaker:define('Active Speaker','Wisselt bij duidelijke sprekerwissels. Bij twijfel blijven beide sprekers in beeld.',{
  layout:'speaker',denoise:true,captionSize:70,wordsPerGroup:4,accent:'7AE7FF'
 }),
 podcast:define('Podcast','Volledig gesprek in beeld met zachte achtergrond, rustige tekst en ruisreductie.',{
  layout:'blur',blur:30,denoise:true,captionStyle:'minimal',captionSize:56,captionOutline:4,emphasis:false,wordsPerGroup:6
 }),
 clean:define('Clean Viral','Automatische kadrering met compacte witte ondertitels zonder animatie.',{
  captionStyle:'minimal',captionSize:50,captionOutline:3,emphasis:false
 }),
 funny:define('Funny Moments','Volledig beeld met warmgele, geanimeerde ondertitels.',{
  layout:'blur',blur:14,color:'FFE491',captionSize:84,captionOutline:9,emphasis:false,captionFont:'Verdana',wordsPerGroup:3
 }),
 'high-energy':define('High Energy','Grote turquoise tekst met extra omlijning en woordmarkering bij woordtijdcodes.',{
  color:'64FFDA',captionSize:94,captionOutline:11,captionFont:'Arial Narrow',blur:32,wordsPerGroup:2,accent:'FFEF52'
 }),
 original:define('Original','Behoudt het bronformaat zonder tekstlagen, normalisatie of ruisreductie. De montage blijft behouden.',{
  outputRatio:'original',layout:'fit',normalizeAudio:false,emphasis:false
 })
};
function presetSettings(id,style){
 if(!Object.hasOwn(presets,id))return {};
 const settings={...presets[id].settings};
 if(style==='minimal'&&['viral-streamer','speaker'].includes(id)){
  settings.captionStyle='minimal';
  settings.captionSize=50;
  if(id==='viral-streamer')Object.assign(settings,{captionFont:'Arial',captionOutline:7,wordsPerGroup:3,accent:'FFDE38'});
 }
 return settings;
}
module.exports={presets,presetSettings};
