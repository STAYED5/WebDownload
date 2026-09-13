const { exec, execFile, spawn } = require("child_process");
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
const spotdl = path.join(
  process.env.LOCALAPPDATA || "",
  "Programs",
  "Python",
  "Python312",
  "Scripts",
  "spotdl.exe",
);
const activeProcesses = new Map();
const esSpotifyUrl = (url) => /(^|https?:\/\/)(open\.)?spotify\.com\//i.test(url);

function leerMetadataSpotify(url, callback) {
  const archivo = path.join(__dirname, "temp", `spotify-${Date.now()}.spotdl`);
  execFile(
    spotdl,
    ["save", url, "--save-file", archivo, "--headless"],
    { windowsHide: true },
    (error) => {
      if (error) return callback(error);
      fs.readFile(archivo, "utf8", (readError, contenido) => {
        fs.unlink(archivo, () => {});
        if (readError) return callback(readError);
        try {
          callback(null, JSON.parse(contenido));
        } catch (parseError) {
          callback(parseError);
        }
      });
    },
  );
}

function spotifySong(song, index) {
  const artists = Array.isArray(song.artists)
    ? song.artists.map((artist) => artist.name || artist).join(", ")
    : song.artist || "Spotify";
  return {
    posicion: index + 1,
    titulo: song.name || song.title || `Cancion ${index + 1}`,
    url: song.url || song.song_url,
    thumbnail: song.cover_url || song.album?.cover_url || "",
    canal: artists,
    duracion: song.duration || 0,
  };
}

function descargarSpotify(url, titulo, socketId, res) {
  const folder = path.join(__dirname, "temp", `spotify-${Date.now()}`);
  const output = path.join(folder, "{artist} - {title}.{output-ext}");
  fs.mkdirSync(folder, { recursive: true });
  const proceso = spawn(
    spotdl,
    ["download", url, "--format", "mp3", "--output", output, "--headless", "--overwrite", "force"],
    { windowsHide: true },
  );
  trackProcess(socketId, proceso);

  proceso.stdout.on("data", (data) => {
    const match = data.toString().match(/(\d+)%/);
    if (match) {
      io.to(socketId).emit("progreso", {
        porcentaje: Number(match[1]),
        estado: "Descargando desde Spotify...",
      });
    }
  });

  proceso.on("error", () => {
    fs.rm(folder, { recursive: true, force: true }, () => {});
    res.status(500).json({ mensaje: "No se pudo iniciar spotDL" });
  });

  proceso.on("close", (codigo) => {
    if (codigo !== 0) {
      fs.rm(folder, { recursive: true, force: true }, () => {});
      return res.status(500).json({ mensaje: "No se pudo descargar desde Spotify" });
    }
    const archivo = fs
      .readdirSync(folder)
      .map((nombre) => path.join(folder, nombre))
      .find((nombre) => path.extname(nombre).toLowerCase() === ".mp3");
    if (!archivo) {
      fs.rm(folder, { recursive: true, force: true }, () => {});
      return res.status(500).json({ mensaje: "Spotify no genero un archivo descargable" });
    }
    io.to(socketId).emit("progreso", { porcentaje: 100, estado: "¡Descarga completada!" });
    io.to(socketId).emit("ultima-descarga", { titulo });
    res.download(archivo, `${titulo}.mp3`, () => {
      fs.rm(folder, { recursive: true, force: true }, () => {});
    });
  });
}

function trackProcess(socketId, proceso) {
  if (!activeProcesses.has(socketId)) {
    activeProcesses.set(socketId, new Set());
  }
  activeProcesses.get(socketId).add(proceso);
  proceso.once("close", () => {
    const procesos = activeProcesses.get(socketId);
    if (!procesos) return;
    procesos.delete(proceso);
    if (!procesos.size) activeProcesses.delete(socketId);
  });
}

function stopProcesses(socketId) {
  const procesos = activeProcesses.get(socketId);
  if (!procesos) return 0;
  for (const proceso of procesos) {
    if (!proceso.killed) {
      execFile("taskkill", ["/pid", String(proceso.pid), "/T", "/F"], () => {});
    }
  }
  return procesos.size;
}

const io = new Server(servidor, {
  cors: {
    origin: "*",
  },
});

io.on("connection", (socket) => {
  console.log("Cliente conectado:", socket.id);

  socket.on("disconnect", () => {
    console.log("Cliente desconectado");
    stopProcesses(socket.id);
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

app.post("/download/cancel", (req, res) => {
  const { socketId } = req.body;
  if (!socketId) {
    return res.status(400).json({ mensaje: "Falta el identificador de sesión" });
  }
  const detenidos = stopProcesses(socketId);
  io.to(socketId).emit("progreso", {
    porcentaje: 0,
    estado: detenidos ? "Descarga detenida" : "No hay descargas activas",
  });
  res.json({ detenidos });
});

app.post("/info", (req, res) => {
  const url = req.body.url;

  if (!url) {
    return res.status(400).json({
      error: "Debes proporcionar una URL.",
    });
  }
  if (esSpotifyUrl(url)) {
    return leerMetadataSpotify(url, (error, metadata) => {
      if (error || !metadata?.length) {
        return res.status(500).json({ error: "No se pudo leer el enlace de Spotify." });
      }
      const song = spotifySong(metadata[0], 0);
      res.json({
        titulo: song.titulo,
        año: null,
        duracion: song.duracion,
        thumbnail: song.thumbnail,
        canal: song.canal,
        formatos: [{ format_id: "spotify", acodec: "mp3", vcodec: "none", abr: 320 }],
      });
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

app.post("/download/playlist", (req, res) => {
  const { url, mode, socketId } = req.body;

  if (!url || !socketId || !["audio", "video"].includes(mode)) {
    return res.status(400).json({ mensaje: "Datos de playlist incompletos" });
  }

  const folder = path.join(__dirname, "temp", `playlist-${Date.now()}`);
  const zipPath = `${folder}.zip`;
  const outputTemplate = path.join(folder, "%(playlist_index)03d - %(title)s.%(ext)s");
  const args = ["--yes-playlist", "--newline", "-o", outputTemplate];

  if (mode === "audio") {
    args.push(
      "-x",
      "--audio-format",
      "mp3",
      "--audio-quality",
      "0",
      "--embed-thumbnail",
      "--embed-metadata",
    );
  } else {
    args.push("-f", "bestvideo+bestaudio/best", "--merge-output-format", "mp4");
  }

  args.push(url);
  fs.mkdirSync(folder, { recursive: true });

  const proceso = spawn(ytDlp, args, { windowsHide: true });
  trackProcess(socketId, proceso);
  const notificarProgreso = (data) => {
    const match = data.toString().match(/(\d+\.?\d*)%/);
    if (match) {
      io.to(socketId).emit("progreso", {
        porcentaje: Math.round(Number(match[1])),
        estado: `Preparando playlist ${mode === "audio" ? "MP3" : "MP4"}...`,
      });
    }
  };

  proceso.stdout.on("data", notificarProgreso);
  proceso.stderr.on("data", notificarProgreso);

  proceso.on("error", (error) => {
    console.log(error);
    fs.rm(folder, { recursive: true, force: true }, () => {});
    res.status(500).json({ mensaje: "No se pudo iniciar la playlist" });
  });

  proceso.on("close", (codigo) => {
    if (codigo !== 0) {
      fs.rm(folder, { recursive: true, force: true }, () => {});
      return res.status(500).json({ mensaje: "No se pudo descargar la playlist" });
    }

    execFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Compress-Archive -Path '${folder}\\*' -DestinationPath '${zipPath}' -Force`,
      ],
      (error) => {
        if (error) {
          fs.rm(folder, { recursive: true, force: true }, () => {});
          return res.status(500).json({ mensaje: "No se pudo crear el ZIP" });
        }

        io.to(socketId).emit("progreso", {
          porcentaje: 100,
          estado: "¡Playlist completada!",
        });

        res.download(zipPath, `noxcore-playlist-${mode}.zip`, () => {
          fs.rm(folder, { recursive: true, force: true }, () => {});
          fs.rm(zipPath, { force: true }, () => {});
        });
      },
    );
  });
});

app.post("/playlist/info", (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({ mensaje: "Falta el enlace de la playlist" });
  }
  if (esSpotifyUrl(url)) {
    return leerMetadataSpotify(url, (error, metadata) => {
      if (error || !metadata?.length) {
        return res.status(500).json({ mensaje: "No se pudo leer la playlist de Spotify." });
      }
      res.json({
        titulo: "Playlist de Spotify",
        canciones: metadata.map(spotifySong),
      });
    });
  }

  execFile(
    ytDlp,
    ["--flat-playlist", "--dump-single-json", "--skip-download", url],
    { windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
    (error, stdout) => {
      if (error) {
        return res.status(500).json({ mensaje: "No se pudo leer la playlist" });
      }

      try {
        const datos = JSON.parse(stdout);
        const canciones = (datos.entries || [])
          .filter((entry) => entry && (entry.url || entry.id))
          .map((entry, index) => ({
            posicion: index + 1,
            titulo: entry.title || `Cancion ${index + 1}`,
            url: entry.webpage_url || entry.url || `https://www.youtube.com/watch?v=${entry.id}`,
            thumbnail: entry.thumbnail || "",
          }));

        res.json({ titulo: datos.title || "Playlist", canciones });
      } catch (parseError) {
        res.status(500).json({ mensaje: "La playlist devolvio datos invalidos" });
      }
    },
  );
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
  trackProcess(socketId, proceso);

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

  if (esSpotifyUrl(url)) {
    return descargarSpotify(url, titulo, socketId, res);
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
  trackProcess(socketId, proceso);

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
