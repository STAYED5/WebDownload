const { exec, spawn } = require("child_process");
const express = require("express");
const cors = require("cors");
const app = express();
const path = require("path");
const fs = require("fs");
const options = {
  key: fs.readFileSync("./certs/localhost-key.pem"),
  cert: fs.readFileSync("./certs/localhost.pem"),
};

const http = require("http");
const https = require("https");
const servidor = https.createServer(options, app);
const { Server } = require("socket.io");
const { stderr, stdout } = require("process");
const ytDlp = path.join(__dirname, "src", "yt-dlp.exe");

const io = new Server(servidor, {
  cors: {
    origin: "*",
  },
});

io.on("connection", (socket) => {
  console.log("Cliente conectado:", socket.id);

  socket.on("disconnect", () => {
    console.log("Cliente desconectado");
  });
});

let usuariosConectados = 0;

io.on("connection", (socket) => {
  usuariosConectados++;

  console.log("Cliente conectado:", socket.id);

  io.emit("usuarios", usuariosConectados);

  socket.on("disconnect", () => {
    usuariosConectados--;

    console.log("Cliente desconectado");

    io.emit("usuarios", usuariosConectados);
  });
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../front")));

app.post("/info", (req, res) => {
  const url = req.body.url;

  if (!url) {
    return res.status(400).json({
      error: "Debes proporcionar una URL.",
    });
  }
  console.log("Iniciando Busqueda");
  console.log(url);

  exec(`${ytDlp} -J "${url}"`, { windowsHide: true }, (err, stdout, stderr) => {
    if (err) {
      console.log(err);
      return res.status(500).json({
        error: "Error al obtener la información",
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

      formatos: datos.formats,
    };

    res.json(informacion);
  });
});

app.post("/download/video", (req, res) => {
  const { url, titulo, formato, tieneAudio, socketId } = req.body;
  console.log(socketId);

  if (
    !url ||
    !titulo ||
    !formato ||
    !socketId ||
    typeof tieneAudio !== "boolean"
  ) {
    return res.status(400).json({
      mensaje: "Datos faltantes",
    });
  }

  console.log("Datos cargados!");
  console.log(url);
  console.log(titulo);

  const nombreSeguro = titulo.replace(/[<>:"/\\|?*]/g, "-");
  const ruta = path.join(__dirname, "temp", `${nombreSeguro}.mp4`);
  const selector = tieneAudio ? formato : `${formato}+bestaudio`;
  const proceso = spawn(
    ytDlp,
    [
      "-f",
      selector,
      "-N",
      "8",
      "--merge-output-format",
      "mp4",
      "-o",
      ruta,
      url,
    ],
    { windowsHide: true },
  );

  let progreso = 0;

  proceso.stderr.on("data", (data) => {
    console.log(data.toString());
  });

  let etapa = "video";

  proceso.stdout.on("data", (data) => {
    const mensaje = data.toString();

    console.log(mensaje);

    if (
      mensaje.includes("Merging formats") ||
      mensaje.includes("[Merger]") ||
      mensaje.includes("[ExtractAudio]")
    ) {
      etapa = "merge";

      io.to(socketId).emit("estado", "Combinando archivos...");
    }

    const destino = mensaje.match(/\.f(\d+)\./);

    if (destino) {
      const formatId = destino[1];

      if (Number(formatId) === Number(formato)) {
        etapa = "video";
      } else {
        etapa = "audio";
      }

      console.log("Etapa:", etapa);
    }

    const match = mensaje.match(/(\d+\.?\d*)%/);

    if (match) {
      const porcentaje = parseFloat(match[1]);

      let progreso;
      let estado = "Descargando...";

      switch (etapa) {
        case "video":
          progreso = porcentaje * 0.8;
          estado = "Descargando video...";
          break;

        case "audio":
          progreso = 80 + porcentaje * 0.15;
          estado = "Descargando audio...";
          break;

        case "merge":
          progreso = 95;
          estado = "Combinando archivos...";
          break;
      }

      progreso = Math.round(progreso);

      io.to(socketId).emit("progreso", {
        porcentaje: progreso,
        estado,
      });

      console.log(`[${etapa}] ${progreso}%`);
    }
  });

  proceso.on("error", (err) => {
    console.log(err);
    return res.status(500).json({
      mensaje: "Error al ejecutar yt-dlp",
    });
  });

  proceso.on("close", (codigo) => {
    if (codigo !== 0) {
      return res.status(500).json({
        mensaje: "Error al descargar",
      });
    }
    io.to(socketId).emit("progreso", {
      porcentaje: "100",
      estado: "¡Descarga completada!",
    });

    io.to(socketId).emit("ultima-descarga", {
      titulo,
    });

    console.log("¡Descarga completada!");
    res.download(ruta, () => {
      fs.unlink(ruta, () => {});
    });
  });
});

app.post("/download/audio", (req, res) => {
  const { url, titulo, socketId } = req.body;

  if (!url || !titulo || !socketId) {
    return res.status(400).json({
      mensaje: "Faltan datos",
    });
  }

  console.log("Datos cargados!");
  console.log(url);
  console.log(titulo);

  const nombreSeguro = titulo.replace(/[<>:"/\\|?*]/g, "-");
  const ruta = path.join(__dirname, "temp", `${nombreSeguro}.mp3`);

  const proceso = spawn(
    ytDlp,
    [
      "-x",
      "--audio-format",
      "mp3",
      "--audio-quality",
      "0",
      "--embed-thumbnail",
      "--embed-metadata",
      "--add-metadata",
      "--embed-chapters",
      "--parse-metadata",
      "playlist_index:%(track_number)s",
      "--parse-metadata",
      "title:%(meta_title)s",
      "--parse-metadata",
      "uploader:%(artist)s",
      "--replace-in-metadata",
      "artist",
      " - ",
      ", ",
      "--replace-in-metadata",
      "artist",
      " & ",
      ", ",
      "--retries",
      "10",
      "--fragment-retries",
      "10",
      "-N",
      "8",
      "-o",
      ruta,
      url,
    ],
    { windowsHide: true },
  );

  let progreso = 0;

  proceso.stderr.on("data", (data) => {
    console.log(data.toString());
  });

  let etapa = "descarga";

  proceso.stdout.on("data", (data) => {
    const mensaje = data.toString();

    // Empieza la conversión a MP3
    if (mensaje.includes("[ExtractAudio]")) {
      etapa = "convirtiendo";

      io.to(socketId).emit("progreso", {
        porcentaje: 90,
        estado: "Convirtiendo a MP3...",
      });
    }

    const match = mensaje.match(/(\d+\.?\d*)%/);

    if (match) {
      const porcentaje = parseFloat(match[1]);

      let progreso;
      let estado;

      switch (etapa) {
        case "descarga":
          progreso = porcentaje * 0.9;
          estado = "Descargando audio...";
          break;

        case "convirtiendo":
          progreso = 90;
          estado = "Convirtiendo a MP3...";
          break;
      }

      progreso = Math.round(progreso);

      io.to(socketId).emit("progreso", {
        porcentaje: progreso,
        estado,
      });

      console.log(`[${etapa}] ${progreso}%`);
    }
  });

  proceso.on("error", (err) => {
    console.log(err);
    return res.status(500).json({
      mensaje: "Error al ejecutar yt-dlp",
    });
  });

  proceso.on("close", (codigo) => {
    if (codigo !== 0) {
      return res.status(500).json({
        mensaje: "Error al descargar",
      });
    }

    io.to(socketId).emit("progreso", {
      porcentaje: 100,
      estado: "¡Descarga completada!",
    });

    io.to(socketId).emit("ultima-descarga", {
      titulo,
    });
    console.log("¡Descarga completada!");

    res.download(ruta, () => {
      fs.unlink(ruta, () => {});
    });
  });
});

servidor.listen(3000, "0.0.0.0", () => {
  console.log("Servidor iniciado");
});
