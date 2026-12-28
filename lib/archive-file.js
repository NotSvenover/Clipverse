'use strict';
// The stored hash ties an entry to an import. A cheap local stat must also
// distinguish a replacement with the same byte count and restored mtime.
// Older databases only have size and mtime. Do not rewrite their entries.
function stamp(file){
 return [file.dev,file.ino,file.birthtimeMs,file.ctimeMs].join('/');
}
function identity(file,sha256){
 if(!file.isFile()||file.size<=0)throw Error('Geen bruikbaar archiefbestand.');
 return {size:file.size,mtimeMs:file.mtimeMs,stamp:stamp(file),sha256};
}
function unchanged(file,saved,sha256){
 return !!sha256&&saved?.sha256===sha256&&saved.size===file.size&&saved.mtimeMs===file.mtimeMs&&
  (saved.stamp===undefined||saved.stamp===stamp(file))&&(!file.isFile||file.isFile());
}
module.exports={identity,unchanged};
