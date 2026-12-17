import fs from 'fs';
import path from 'path';

// eslint-disable-next-line import/no-named-as-default
import Axios from 'axios';

const INPUT_FILES_DIR = path.join(__dirname, '../../data/inputFiles');
const PENDING_UPLOAD_PREFIX = 'pending-test-upload:';

const MIME_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
};

export interface CcdDocument {
  document_url: string;
  document_binary_url: string;
  document_filename: string;
}

const mimeTypeFor = (fileName: string): string =>
  MIME_TYPES[path.extname(fileName).toLowerCase()] ?? 'application/octet-stream';

export async function uploadTestDocument(fileName: string): Promise<CcdDocument> {
  const filePath = path.join(INPUT_FILES_DIR, fileName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Test document '${fileName}' not found in ${INPUT_FILES_DIR}`);
  }

  const formData = new FormData();
  formData.append('files', new Blob([fs.readFileSync(filePath)], { type: mimeTypeFor(fileName) }), fileName);
  formData.append('classification', 'PUBLIC');
  formData.append('caseTypeId', process.env.CASE_TYPE_ID ?? 'PCS');
  formData.append('jurisdictionId', 'PCS');

  const response = await Axios.post(`${process.env.CDAM_URL}/cases/documents`, formData, {
    timeout: 30_000,
    headers: {
      Authorization: `Bearer ${process.env.BEARER_TOKEN}`,
      ServiceAuthorization: `Bearer ${process.env.SERVICE_AUTH_TOKEN}`,
    },
  });

  const document = response.data?.documents?.[0];
  const selfHref = document?._links?.self?.href;
  const binaryHref = document?._links?.binary?.href;
  if (!selfHref || !binaryHref) {
    throw new Error(`CDAM returned no document links for '${fileName}'`);
  }

  return {
    document_url: selfHref,
    document_binary_url: binaryHref,
    document_filename: document.originalDocumentName ?? fileName,
  };
}

export function testDocument(fileName: string): CcdDocument {
  if (!fs.existsSync(path.join(INPUT_FILES_DIR, fileName))) {
    throw new Error(`Test document '${fileName}' not found in ${INPUT_FILES_DIR}`);
  }
  return {
    document_url: `${PENDING_UPLOAD_PREFIX}${fileName}`,
    document_binary_url: `${PENDING_UPLOAD_PREFIX}${fileName}/binary`,
    document_filename: fileName,
  };
}

const isPendingUpload = (value: unknown): value is CcdDocument =>
  typeof (value as CcdDocument | null)?.document_url === 'string' &&
  (value as CcdDocument).document_url.startsWith(PENDING_UPLOAD_PREFIX);

export async function withUploadedTestDocuments<T>(payload: T): Promise<T> {
  if (!process.env.CDAM_URL) {
    throw new Error('CDAM_URL is not set');
  }
  const uploads: Promise<void>[] = [];
  const copy = (value: unknown): unknown => {
    if (isPendingUpload(value)) {
      const document = { ...value };
      uploads.push(uploadTestDocument(value.document_filename).then(uploaded => Object.assign(document, uploaded)));
      return document;
    }
    if (Array.isArray(value)) {
      return value.map(copy);
    }
    if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]));
    }
    return value;
  };
  const result = copy(payload) as T;
  await Promise.all(uploads);
  return result;
}
