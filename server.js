/**
 * TeleVault Backend — Node.js + GramJS
 * Connects as a REAL Telegram USER (no bot) via MTProto.
 *
 * Deploy to Railway: https://railway.app
 * Deploy to Render:  https://render.com
 */

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');

const app = express();

app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '10mb' }));

// Serve the frontend (index.html in same folder)
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2000 * 1024 * 1024 }, // 2 GB
});

// ── Client cache ──────────────────────────────────────────────────────────────
const clients = new Map();

async function getClient(apiId, apiHash, session = '') {
  const key = `${apiId}:${session.slice(0, 20)}`;
  if (clients.has(key)) {
    const c = clients.get(key);
    if (c.connected) return c;
    clients.delete(key);
  }
  const client = new TelegramClient(
    new StringSession(session),
    parseInt(apiId),
    apiHash,
    { connectionRetries: 5 }
  );
  await client.connect();
  clients.set(key, client);
  return client;
}

// ── Auth: Send Code ───────────────────────────────────────────────────────────
app.post('/auth/send-code', async (req, res) => {
  const { apiId, apiHash, phone } = req.body;
  try {
    const client = new TelegramClient(
      new StringSession(''), parseInt(apiId), apiHash, { connectionRetries: 3 }
    );
    await client.connect();
    const result = await client.invoke(new Api.auth.SendCode({
      phoneNumber: phone,
      apiId: parseInt(apiId),
      apiHash,
      settings: new Api.CodeSettings({}),
    }));
    clients.set(result.phoneCodeHash, client);
    res.json({ phoneCodeHash: result.phoneCodeHash });
  } catch (e) {
    console.error('send-code:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ── Auth: Verify Code ─────────────────────────────────────────────────────────
app.post('/auth/verify', async (req, res) => {
  const { apiId, apiHash, phone, phoneCodeHash, code, password } = req.body;
  try {
    let client = clients.get(phoneCodeHash);
    if (!client) {
      client = new TelegramClient(
        new StringSession(''), parseInt(apiId), apiHash, { connectionRetries: 3 }
      );
      await client.connect();
    }

    let user;
    try {
      const result = await client.invoke(new Api.auth.SignIn({
        phoneNumber: phone,
        phoneCodeHash,
        phoneCode: code,
      }));
      user = result.user;
    } catch (e) {
      if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') {
        if (!password) return res.status(400).json({ error: '2FA password required' });
        const { computeCheck } = require('telegram/Password');
        const passwordInfo = await client.invoke(new Api.account.GetPassword());
        const inputCheck = await computeCheck(passwordInfo, password);
        const result2 = await client.invoke(new Api.auth.CheckPassword({ password: inputCheck }));
        user = result2.user;
      } else throw e;
    }

    const session = client.session.save();
    clients.delete(phoneCodeHash);
    clients.set(`${apiId}:${session.slice(0, 20)}`, client);

    res.json({
      session,
      user: {
        id: user.id?.toString(),
        firstName: user.firstName || '',
        lastName: user.lastName || '',
        username: user.username || '',
        phone: user.phone || '',
      }
    });
  } catch (e) {
    console.error('verify:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ── Files: List ───────────────────────────────────────────────────────────────
app.post('/files/list', async (req, res) => {
  const { session, apiId, apiHash } = req.body;
  try {
    const client = await getClient(apiId, apiHash, session);
    const files = [];

    const [docMessages, photoMessages] = await Promise.all([
      client.getMessages('me', { limit: 200, filter: new Api.InputMessagesFilterDocument() }),
      client.getMessages('me', { limit: 200, filter: new Api.InputMessagesFilterPhotos() }),
    ]);

    const allMessages = [...docMessages, ...photoMessages].sort((a, b) => b.date - a.date);

    for (const msg of allMessages) {
      let fileInfo = null;
      if (msg.document) {
        const doc = msg.document;
        const nameAttr = doc.attributes?.find(a => a.className === 'DocumentAttributeFilename');
        let name = nameAttr?.fileName || `file_${msg.id}`;
        const mimeType = doc.mimeType || 'application/octet-stream';
        if (!name.includes('.') && mimeType !== 'application/octet-stream') {
          const ext = mimeType.split('/')[1]?.split(';')[0];
          if (ext) name += '.' + ext;
        }
        fileInfo = {
          id: `doc_${msg.id}`,
          name,
          size: doc.size?.toJSNumber ? doc.size.toJSNumber() : (doc.size || 0),
          mimeType,
          category: getCategory(name, mimeType),
          date: msg.date,
          messageId: msg.id,
        };
      } else if (msg.photo) {
        fileInfo = {
          id: `photo_${msg.id}`,
          name: `photo_${msg.id}.jpg`,
          size: 0,
          mimeType: 'image/jpeg',
          category: 'image',
          date: msg.date,
          messageId: msg.id,
        };
      }
      if (fileInfo) files.push(fileInfo);
    }
    res.json({ files });
  } catch (e) {
    console.error('list:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ── Files: Upload ─────────────────────────────────────────────────────────────
app.post('/files/upload', upload.single('file'), async (req, res) => {
  const { session, apiId, apiHash } = req.body;
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'No file provided' });
  try {
    const client = await getClient(apiId, apiHash, session);
    const uploadedFile = await client.uploadFile({
      file: file.buffer,
      workers: 4,
      fileName: file.originalname,
    });
    const message = await client.sendFile('me', {
      file: uploadedFile,
      forceDocument: true,
      caption: '',
      attributes: [new Api.DocumentAttributeFilename({ fileName: file.originalname })],
    });
    res.json({
      file: {
        id: `doc_${message.id}`,
        name: file.originalname,
        size: file.size,
        mimeType: file.mimetype,
        category: getCategory(file.originalname, file.mimetype),
        date: Math.floor(Date.now() / 1000),
        messageId: message.id,
      }
    });
  } catch (e) {
    console.error('upload:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ── Files: Download ───────────────────────────────────────────────────────────
app.get('/files/download', async (req, res) => {
  const { session, apiId, apiHash, messageId, filename } = req.query;
  try {
    const client = await getClient(apiId, apiHash, session);
    const messages = await client.getMessages('me', { ids: [parseInt(messageId)] });
    const msg = messages[0];
    if (!msg) return res.status(404).json({ error: 'File not found' });
    const buffer = await client.downloadMedia(msg, {});
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename || 'file')}"`);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(buffer);
  } catch (e) {
    console.error('download:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ── Files: Delete ─────────────────────────────────────────────────────────────
app.post('/files/delete', async (req, res) => {
  const { session, apiId, apiHash, messageId } = req.body;
  try {
    const client = await getClient(apiId, apiHash, session);
    await client.deleteMessages('me', [parseInt(messageId)], { revoke: true });
    res.json({ success: true });
  } catch (e) {
    console.error('delete:', e.message);
    res.status(400).json({ error: e.message });
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function getCategory(name = '', mimeType = '') {
  const ext = name.split('.').pop().toLowerCase();
  if (['jpg','jpeg','png','gif','webp','svg','bmp','heic'].includes(ext) || mimeType.startsWith('image/')) return 'image';
  if (['mp4','mov','avi','mkv','webm','m4v'].includes(ext) || mimeType.startsWith('video/')) return 'video';
  if (['mp3','wav','flac','aac','ogg','m4a'].includes(ext) || mimeType.startsWith('audio/')) return 'audio';
  if (['zip','rar','7z','tar','gz','bz2'].includes(ext)) return 'archive';
  return 'document';
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ TeleVault running on port ${PORT}`));
