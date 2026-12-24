export type WritableFile = {
  write(data: Blob | Uint8Array): Promise<void>;
  close(): Promise<void>;
};

export type LocalFileHandle = {
  name: string;
  createWritable(): Promise<WritableFile>;
  requestPermission?(options: { mode: "readwrite" }): Promise<PermissionState>;
};

type ReadWriteHandle = LocalFileHandle & { getFile(): Promise<File> };

export type LocalSelection = {
  name: string;
  read(): Promise<File>;
  handle?: LocalFileHandle;
};

type OpenFilePicker = (options: {
  multiple: false;
  types: { description: string; accept: { "application/yaml": string[] } }[];
}) => Promise<ReadWriteHandle[]>;

function chooseUpload(): Promise<File | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".yaml,.yml,application/yaml";
    input.hidden = true;
    const finish = (file: File | null) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener("change", () => finish(input.files?.item(0) ?? null), { once: true });
    input.addEventListener("cancel", () => finish(null), { once: true });
    document.body.append(input);
    try {
      input.click();
    } catch (error) {
      input.remove();
      reject(error);
    }
  });
}

export async function chooseLocalFile(): Promise<LocalSelection | null> {
  const browser = window as Window & { showOpenFilePicker?: OpenFilePicker };
  if (typeof browser.showOpenFilePicker === "function") {
    const [handle] = await browser.showOpenFilePicker({
      multiple: false,
      types: [{ description: "Archie model", accept: { "application/yaml": [".yaml", ".yml"] } }],
    });
    return handle ? { name: handle.name, read: () => handle.getFile(), handle } : null;
  }
  const file = await chooseUpload();
  return file ? { name: file.name, read: async () => file } : null;
}
