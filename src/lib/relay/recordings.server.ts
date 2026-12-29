import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const directory = join(process.cwd(), "data", "recordings");
const groups = join(process.cwd(), "data", "group-media");

export function recordingId(raw: string | null) {
  if (!raw || !/^[1-9][0-9]{0,8}$/.test(raw)) return null;
  return raw;
}

export async function saveRecording(id: string, bytes: Uint8Array, type: string) {
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, `${id}.bin`), bytes);
  await writeFile(join(directory, `${id}.type`), type || "video/webm", "utf8");
}

export async function readRecording(id: string) {
  try {
    const bytes = await readFile(join(directory, `${id}.bin`));
    const type = (await readFile(join(directory, `${id}.type`), "utf8").catch(() => "video/webm")).trim() || "video/webm";
    return { bytes, type };
  } catch {
    return null;
  }
}

export async function saveGroupMedia(id: string, bytes: Uint8Array, type: string) {
  await mkdir(groups, { recursive: true });
  await writeFile(join(groups, `${id}.bin`), bytes);
  await writeFile(join(groups, `${id}.type`), type || "video/webm", "utf8");
}

export async function readGroupMedia(id: string) {
  try {
    const bytes = await readFile(join(groups, `${id}.bin`));
    const type = (await readFile(join(groups, `${id}.type`), "utf8").catch(() => "video/webm")).trim() || "video/webm";
    return { bytes, type };
  } catch {
    return null;
  }
}
