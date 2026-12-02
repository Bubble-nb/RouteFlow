declare global {
  interface Window {
    RouteFlowDownload?: {
      saveBase64(
        base64: string,
        fileName: string,
        mimeType: string,
      ): string;
    };
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves a browser-generated Blob. In the APK the native DownloadBridge writes
 * it to Downloads/RouteFlow (Android 10+) instead of relying on WebView's
 * missing <a download> support. Browsers keep the normal download behavior.
 */
export async function saveBlob(
  blob: Blob,
  fileName: string,
): Promise<string | null> {
  const bridge = window.RouteFlowDownload;
  if (bridge?.saveBase64) {
    const base64 = await blobToBase64(blob);
    const result = bridge.saveBase64(
      base64,
      fileName,
      blob.type || "application/octet-stream",
    );
    if (result.startsWith("error:")) {
      throw new Error(result.slice("error:".length) || "保存失败");
    }
    return result;
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 6000);
  return null;
}
