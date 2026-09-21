import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseReceiptWithGemini } from '../services/geminiParser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname) || '.png';
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, 'comprobante-' + uniqueSuffix + ext);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Solo se permiten archivos de imagen (PNG, JPG, WEBP) o PDF.'));
    }
  }
});

const router = Router();

// POST /api/ai/parse (file upload via form-data)
router.post('/parse', upload.single('receipt'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No se envió ningún archivo de comprobante.' });
    }

    const filePath = req.file.path;
    const mimeType = req.file.mimetype;
    const imageBuffer = fs.readFileSync(filePath);
    const receiptUrl = `/uploads/${req.file.filename}`;
    const customApiKey = req.body.apiKey;

    const parseResult = await parseReceiptWithGemini({
      imageBuffer,
      mimeType,
      customApiKey
    });

    res.json({
      ...parseResult,
      receipt_url: receiptUrl,
      file_name: req.file.originalname
    });
  } catch (err) {
    console.error('Error in /api/ai/parse:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/ai/parse-base64 (direct clipboard paste or base64 image)
router.post('/parse-base64', async (req, res) => {
  try {
    const { base64Data, mimeType = 'image/png', apiKey } = req.body;
    if (!base64Data) {
      return res.status(400).json({ success: false, message: 'base64Data es requerido.' });
    }

    // Clean data URL prefix if present
    const cleanBase64 = base64Data.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');

    // Save to disk
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? '.jpg' : '.png';
    const filename = 'comprobante-' + Date.now() + '-' + Math.round(Math.random() * 1e9) + ext;
    const filePath = path.join(uploadsDir, filename);
    fs.writeFileSync(filePath, buffer);

    const receiptUrl = `/uploads/${filename}`;

    const parseResult = await parseReceiptWithGemini({
      imageBuffer: buffer,
      mimeType,
      customApiKey: apiKey
    });

    res.json({
      ...parseResult,
      receipt_url: receiptUrl
    });
  } catch (err) {
    console.error('Error in /api/ai/parse-base64:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
