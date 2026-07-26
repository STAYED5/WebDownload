const { exec, spawn } = require("child_process");
const express = require("express");
const cors = require("cors");
const app = express();
const path = require("path");
const fs = require("fs");
const http = require("http");
const servidor = http.createServer(app);
const { Server } = require("socket.io");
const { stderr } = require("process");
const ytDlp = path.join(__dirname, "src", "yt-dlp.exe");

const io = new Server(servidor, {
    cors: {
        origin: "*"
    }
});

io.on("connection", (socket) => {

    console.log("Cliente conectado:", socket.id);

    socket.on("disconnect", () => {
        console.log("Cliente desconectado");
    });

});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../front")));

app.post("/info", (req, res) => {
    const url = req.body.url;

    if (!url) {
        return res.status(400).json({
            error: "Debes proporcionar una URL."
        });
    }
    console.log("Iniciando Busqueda");
    console.log(url);

    exec(`${ytDlp} -J "${url}"`, (err, stdout, stderr) => {

        if (err) {
            console.log(err);
            return res.status(500).json({
                error: "Error al obtener la información"
            });
        }

        if (stderr) {
            console.log(stderr);
        }

        const datos = JSON.parse(stdout);

        const contenido = {

            titulo: datos.title,

            canal: datos.channel,

            uploader: datos.uploader,

            album: datos.album,

            track: datos.track,

            año: datos.release_year,

            duracion: datos.duration,

            thumbnail: datos.thumbnail,

        };

        console.log(datos.title);

        const informacion = {

            titulo: datos.title,

            año: datos.release_year,

            duracion: datos.duration,

            thumbnail: datos.thumbnail,

            canal: datos.channel,

            formatos: datos.formats

        };

        res.json(informacion);

    });

});

app.post("/download/video", (req, res) => {

    const { url, titulo, formato, tieneAudio, socketId } = req.body;
    console.log(socketId);

    if (!url || !titulo || !formato || !socketId || typeof tieneAudio !== "boolean") {
        return res.status(400).json({
            mensaje: "Datos faltantes"
        });
    }

    console.log("Datos cargados!");
    console.log(url);
    console.log(titulo);

    const nombreSeguro = titulo.replace(/[<>:"/\\|?*]/g, "-");
    const ruta = path.join(__dirname, "temp", `${nombreSeguro}.mp4`);
    const selector = tieneAudio ? formato : `${formato}+bestaudio`;
    const proceso = spawn(ytDlp, ['-f', selector, '-N', '8', '--merge-output-format', 'mp4', '-o', ruta, url]);

    let progreso = 0;

    proceso.stderr.on('data', (data) => {
        console.log(data.toString());
    });

    let etapa = "video";

    proceso.stdout.on("data", (data) => {

        const mensaje = data.toString();

        if (
            mensaje.includes(".m4a") ||
            mensaje.includes(".webm") ||
            mensaje.includes("Destination")
        ) {

            if (mensaje.includes(".m4a") || mensaje.includes(".webm")) {
                etapa = "audio";
                io.to(socketId).emit("estado", "Descargando audio...");
            }

        }

        if (
            mensaje.includes("Merging formats") ||
            mensaje.includes("[Merger]") ||
            mensaje.includes("[ExtractAudio]")
        ) {

            etapa = "merge";

            io.to(socketId).emit("estado", "Combinando archivos...");
            io.to(socketId).emit("progreso", 95);

        }

        const match = mensaje.match(/(\d+\.?\d*)%/);

        if (match) {

            const porcentaje = parseFloat(match[1]);

            let progreso;

            switch (etapa) {

                case "video":
                    progreso = porcentaje * 0.5;
                    break;

                case "audio":
                    progreso = 50 + porcentaje * 0.4;
                    break;

                case "merge":
                    progreso = 95;
                    break;

            }

            progreso = Math.min(100, Math.round(progreso));

            io.to(socketId).emit("progreso", progreso);

            console.log(`[${etapa}] ${progreso}%`);

        }

    });

    proceso.on('error', (err) => {
        console.log(err);
        return res.status(500).json({
            mensaje: "Error al ejecutar yt-dlp"
        });
    });

    proceso.on("close", (codigo) => {

        if (codigo !== 0) {
            return res.status(500).json({
                mensaje: "Error al descargar"
            });
        }

        io.to(socketId).emit("progreso", 100);
        io.to(socketId).emit("estado", "¡Descarga completada!");
        console.log("¡Descarga completada!");
        res.download(ruta, () => {
            fs.unlink(ruta, () => { });
        });

    });
});


app.post("/download/audio", (req, res) => {

    const { url, titulo, socketId } = req.body;

    if (!url || !titulo || !socketId) {
        return res.status(400).json({
            mensaje: "Faltan datos"
        });
    }

    console.log("Datos cargados!");
    console.log(url);
    console.log(titulo);

    const nombreSeguro = titulo.replace(/[<>:"/\\|?*]/g, "-");
    const ruta = path.join(__dirname, "temp", `${nombreSeguro}.mp3`);

    const proceso = spawn(ytDlp, [
        '-x',
        '--audio-format', 'mp3',
        '--audio-quality', '0',
        '--embed-thumbnail',
        '--embed-metadata',
        '--add-metadata',
        '--embed-chapters',
        '--parse-metadata', 'playlist_index:%(track_number)s',
        '--parse-metadata', 'title:%(meta_title)s',
        '--parse-metadata', 'uploader:%(artist)s',
        '--replace-in-metadata', 'artist', ' - ', ', ',
        '--replace-in-metadata', 'artist', ' & ', ', ',
        '--retries', '10',
        '--fragment-retries', '10',
        '-N', '8',
        '-o', ruta, url
    ]);

    let progreso = 0;

    proceso.stderr.on('data', (data) => {
        console.log(data.toString());
    });

    let etapa = "descarga";

    proceso.stdout.on("data", (data) => {

        const mensaje = data.toString();

        if (
            mensaje.includes("[ExtractAudio]") ||
            mensaje.includes("Destination:")
        ) {

            etapa = "convirtiendo";

            io.to(socketId).emit("estado", "Convirtiendo a MP3...");
            io.to(socketId).emit("progreso", 90);

        }

        const match = mensaje.match(/(\d+\.?\d*)%/);

        if (match) {

            const porcentaje = parseFloat(match[1]);

            let progreso;

            if (etapa === "descarga") {

                progreso = porcentaje * 0.9;

            } else {

                progreso = 90;

            }

            progreso = Math.round(progreso);

            io.to(socketId).emit("progreso", progreso);

            console.log(`[${etapa}] ${progreso}%`);

        }

    });

    proceso.on('error', (err) => {
        console.log(err);
        return res.status(500).json({
            mensaje: "Error al ejecutar yt-dlp"
        });
    });

    proceso.on("close", (codigo) => {

        if (codigo !== 0) {

            return res.status(500).json({
                mensaje: "Error al descargar"
            });

        }

        io.to(socketId).emit("progreso", 100);
        io.to(socketId).emit("estado", "¡Descarga completada!");

        res.download(ruta, () => {
            fs.unlink(ruta, () => { });
        });

    });

});

servidor.listen(3000, () => {
    console.log("Servidor iniciado");
});