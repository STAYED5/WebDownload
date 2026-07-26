const { exec } = require("child_process");

// const formatoBonito={

//     id:formato.format_id,

//     resolucion:formato.height,

//     extension:formato.ext,

//     codec:formato.vcodec,

//     audio:formato.acodec!="none",

//     tamaño:formato.filesize,

//     fps:formato.fps

// }

// const audios = info.formats.filter(f => f.acodec !== "none" && f.vcodec === "none");
// const videos = info.formats.filter(f => f.vcodec !== "none");

exec(`yt-dlp -J "https://youtu.be/jPqBdTIE4UA?si=KXHtX5SdFu30BLeu"`, (err, stdout) => {

    const info = JSON.parse(stdout);
    
    const formatos = info.formats
    .map(f => ({
        id: f.format_id,
        resolucion: `${f.width}x${f.height}`,
        fps: f.fps,
        tamaño: f.filesize,
        codec: f.vcodec,
        audio: f.acodec !== "none"
    }));

console.table(formatos);
console.log(info.title);


//    for (const formato of info.formats) {

//     const formatoBonito = {

//         id: formato.format_id,

//         resolucion: formato.height,

//         extension: formato.ext,

//         codec: formato.vcodec,

//         audio: formato.acodec != "none",

//         tamaño: formato.filesize,

//         fps: formato.fps

//     };

//     console.table(formatoBonito);

// }

});