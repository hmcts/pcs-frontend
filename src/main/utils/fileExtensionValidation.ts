export const BLOCKED_EXTENSIONS = new Set(['.mp3', '.m4a', '.mp4', '.mpeg', '.mpg']);

export const MEDIA_EXTENSIONS = new Set<string>(['.jpg', '.jpeg', '.png', '.bmp', '.tif', '.tiff']);

const WORD_TEMPLATE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.template';
const EXCEL_TEMPLATE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.template';
const POWERPOINT = 'application/vnd.ms-powerpoint';

/**
 * Every extension the document store takes, with the MIME types browsers genuinely send for it. The single
 * source of the allowlist: ALLOWED_EXTENSIONS, the general MIME allowlist and restricted uploads (make a claim)
 * all derive from it, so they cannot drift. Several types per extension where browsers differ by platform
 * (.csv is application/vnd.ms-excel on Windows with Excel installed; .tif is image/x-tiff in some browsers; .rtf is application/msword on Windows with Word installed).
 */
export const EXTENSION_MIME_TYPES: Readonly<Record<string, readonly string[]>> = {
  '.doc': ['application/msword'],
  '.dot': ['application/msword'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.dotx': [WORD_TEMPLATE],
  '.xls': ['application/vnd.ms-excel'],
  '.xlt': ['application/vnd.ms-excel'],
  '.xla': ['application/vnd.ms-excel'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.xltx': [EXCEL_TEMPLATE],
  '.xlsb': ['application/vnd.ms-excel.sheet.binary.macroEnabled.12'],
  '.ppt': [POWERPOINT],
  '.pot': [POWERPOINT],
  '.pps': [POWERPOINT],
  '.ppa': [POWERPOINT],
  '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  '.potx': ['application/vnd.openxmlformats-officedocument.presentationml.template'],
  '.ppsx': ['application/vnd.openxmlformats-officedocument.presentationml.slideshow'],
  '.pdf': ['application/pdf'],
  '.txt': ['text/plain'],
  '.rtf': ['application/rtf', 'text/rtf', 'application/msword'],
  '.csv': ['text/csv', 'application/vnd.ms-excel'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.bmp': ['image/bmp'],
  '.tif': ['image/tiff', 'image/x-tiff'],
  '.tiff': ['image/tiff', 'image/x-tiff'],
};

export const ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set(Object.keys(EXTENSION_MIME_TYPES));

export function getFileExtensionLower(filename: string): string {
  const i = filename.lastIndexOf('.');
  return i >= 0 ? filename.slice(i).toLowerCase() : '';
}

export function isBlockedExtension(filename: string): boolean {
  return BLOCKED_EXTENSIONS.has(getFileExtensionLower(filename));
}

export function isAllowedExtension(filename: string): boolean {
  return ALLOWED_EXTENSIONS.has(getFileExtensionLower(filename));
}

export function isMediaExtension(filename: string): boolean {
  return MEDIA_EXTENSIONS.has(getFileExtensionLower(filename));
}
