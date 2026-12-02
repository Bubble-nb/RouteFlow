const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const OUTPUT_SIZE = 320;
const DATA_URL_LIMIT = 380_000;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("这张图片无法读取，请换一张试试。"));
    image.src = url;
  });
}

/**
 * Center-crops to a square, downsizes to 320px and returns a compact JPEG
 * data URL so the avatar can travel with the account API response.
 */
export async function makeAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("请选择图片文件。");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error("图片不能超过 12MB。");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error("这张图片没有可用的画面。");

    const side = Math.min(width, height);
    const sourceX = (width - side) / 2;
    const sourceY = (height - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前设备无法处理图片。");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.fillStyle = "#f2f3f5";
    context.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
    context.drawImage(
      image,
      sourceX,
      sourceY,
      side,
      side,
      0,
      0,
      OUTPUT_SIZE,
      OUTPUT_SIZE,
    );

    for (const quality of [0.86, 0.72, 0.6]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= DATA_URL_LIMIT) return dataUrl;
    }
    return canvas.toDataURL("image/jpeg", 0.5);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
