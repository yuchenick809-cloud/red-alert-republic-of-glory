import { sleep } from "@/util/time";
import { IOError } from "@/data/vfs/IOError";
import { ArchiveExtractionError } from "@/engine/gameRes/importError/ArchiveExtractionError";
import { InvalidArchiveError } from "@/engine/gameRes/importError/InvalidArchiveError";
import { ModManager } from "@/gui/screen/mainMenu/modSel/ModManager";
import { ModMeta } from "@/gui/screen/mainMenu/modSel/ModMeta";
import { BadModArchiveError } from "@/gui/screen/mainMenu/modSel/BadModArchiveError";
import { IniFile } from "@/data/IniFile";
import { DuplicateModError } from "@/gui/screen/mainMenu/modSel/DuplicateModError";
import { VirtualFile } from "@/data/vfs/VirtualFile";

interface MessageBoxApi {
    alert(message: string, buttonText: string): Promise<void>;
    confirm(message: string, confirmText: string, cancelText: string): Promise<boolean>;
}
interface Storage {
    estimate?(): Promise<{
        quota?: number;
        usage?: number;
    }>;
}
interface Directory {
    listEntries(): Promise<string[]>;
    getOrCreateDirectory(name: string): Promise<Directory>;
    getFileHandles(): AsyncIterable<{
        name: string;
    }>;
    deleteFile(name: string): Promise<void>;
    writeFile(file: VirtualFile): Promise<void>;
    deleteDirectory(name: string, recursive: boolean): Promise<void>;
    name: string;
}
interface EmscriptenFS {
    chdir(path: string): void;
    open(filename: string, flags: string): any;
    write(fd: any, buffer: Uint8Array, offset: number, length: number, position?: number, canOwn?: boolean): number;
    read(fd: any, buffer: Uint8Array, offset: number, length: number, position?: number): number;
    readFile?(filename: string): Uint8Array;
    close(fd: any): void;
    unlink(filename: string): void;
    lookupPath(path: string): {
        node: any;
    };
    cwd(): string;
    stat(filename: string): {
        size: number;
    };
}
interface SevenZipModule {
    FS: EmscriptenFS;
    callMain(args: string[]): void;
}

export class ModImporter {
    private static readonly modFileExtensions = ["mix", "big", "csf", "ini", "art", "rules"];
    private strings: any;
    private messageBoxApi: MessageBoxApi;
    private storage: Storage;

    constructor(strings: any, messageBoxApi: MessageBoxApi, storage: Storage) {
        this.strings = strings;
        this.messageBoxApi = messageBoxApi;
        this.storage = storage;
    }

    async import(file: File, modDirectory: Directory, overwrite: boolean, onProgress: (message: string) => void): Promise<ModMeta> {
        const strings = this.strings;
        let exitCode: number | undefined;
        let exitError: any;
        let sevenZipModule: SevenZipModule;
        try {
            const sevenZipWasmMod = await import("7z-wasm");
            const sevenZipFactory = sevenZipWasmMod.default as any;
            sevenZipModule = await sevenZipFactory({
                locateFile: (path: string) => (path === "7zz.wasm" ? "/7zz.wasm" : path),
                quit: (code: number, error: any) => {
                    exitCode = code;
                    exitError = error;
                },
            });
        }
        catch (error) {
            if (error instanceof WebAssembly.RuntimeError) {
                throw new IOError("Couldn't load 7z-wasm", { cause: error });
            }
            throw error;
        }
        onProgress(strings.get("ts:import_loading_archive") || "正在读取 MOD 压缩包...");
        sevenZipModule.FS.chdir("/tmp");
        const fileName = file.name;
        try {
            const arrayBuffer = await file.arrayBuffer();
            const fileDescriptor = sevenZipModule.FS.open(fileName, "w+");
            sevenZipModule.FS.write(fileDescriptor, new Uint8Array(arrayBuffer), 0, arrayBuffer.byteLength, 0, true);
            sevenZipModule.FS.close(fileDescriptor);
        }
        catch (error) {
            if (error instanceof DOMException) {
                throw new IOError(`File "${fileName}" could not be read (${error.name})`, { cause: error });
            }
            throw error;
        }
        onProgress(strings.get("ts:import_extracting_archive") || "正在解压 MOD 文件...");
        await sleep(50);
        sevenZipModule.callMain(["x", "-y", "-ssc-", "-x!__MACOSX*", "-x!*/", fileName, "*.*"]);
        if (exitCode) {
            if (exitCode !== 1) {
                throw new InvalidArchiveError("7-Zip exited with code " + exitCode, { cause: exitError });
            }
            if (exitError?.message?.match(/out of memory|allocation/i)) {
                throw new RangeError("Out of memory", { cause: exitError });
            }
            throw new ArchiveExtractionError("Archive extraction failed with code " + exitCode, {
                cause: exitError,
            });
        }
        try {
            sevenZipModule.FS.unlink(fileName);
        } catch {
            // ignore
        }
        let currentNode = sevenZipModule.FS.lookupPath(sevenZipModule.FS.cwd()).node;
        let extractedFiles = Object.keys(currentNode.contents).filter((name) => {
            const node = currentNode.contents[name];
            // Skip directories and macOS resource forks
            return !name.startsWith("._") && !node?.isFolder;
        });
        const modMeta = new ModMeta();
        const cleanup = () => {
            ({ node: currentNode } = sevenZipModule.FS.lookupPath(sevenZipModule.FS.cwd()));
            for (const filename of Object.keys(currentNode.contents)) {
                try {
                    if (!currentNode.contents[filename]?.isFolder) {
                        sevenZipModule.FS.unlink(filename);
                    }
                } catch {
                    // ignore
                }
            }
        };

        try {
            const existingEntries = await modDirectory.listEntries();
            let modId: string;
            const metaKey = extractedFiles.find((f) => f.toLowerCase() === ModManager.modMetaFileName.toLowerCase());
            if (metaKey) {
                const metaFile = this.readFileFromEmFs(sevenZipModule.FS, metaKey);
                try {
                    modMeta.fromIniFile(new IniFile(metaFile.readAsString("utf-8")));
                }
                catch {
                    throw new BadModArchiveError("Mod meta file is invalid");
                }
                modId = modMeta.id!;
                if (!overwrite && existingEntries.find((entry) => entry.toLowerCase() === modId.toLowerCase())) {
                    throw new DuplicateModError(`A mod with the id "${modMeta.id}" already exists`);
                }
            }
            else {
                if (!extractedFiles.some((filename) => ModImporter.modFileExtensions.includes(filename.toLowerCase().split(".").pop() || ""))) {
                    throw new BadModArchiveError("Archive doesn't contain a valid mod");
                }
                if (!(await this.messageBoxApi.confirm(this.strings.get("GUI:ImportModUnsupportedWarn"), this.strings.get("GUI:Continue"), this.strings.get("GUI:Cancel")))) {
                    cleanup();
                    return modMeta;
                }
                modId = (await this.promptFolderName(existingEntries)) ?? "imported-mod";
                modMeta.id = modId;
                modMeta.name = modId;
            }
            const targetDirectory = await modDirectory.getOrCreateDirectory(modId);
            for await (const fileHandle of targetDirectory.getFileHandles()) {
                await targetDirectory.deleteFile(fileHandle.name);
            }
            for (const filename of extractedFiles) {
                onProgress(strings.get("ts:import_importing", filename) || `正在导入 ${filename}...`);
                try {
                    const virtualFile = this.readFileFromEmFs(sevenZipModule.FS, filename);
                    await targetDirectory.writeFile(virtualFile);
                }
                catch (error) {
                    await modDirectory.deleteDirectory(targetDirectory.name, true);
                    throw error;
                }
                finally {
                    try {
                        sevenZipModule.FS.unlink(filename);
                    } catch {
                        // ignore
                    }
                }
            }
            return modMeta;
        }
        catch (error) {
            cleanup();
            throw error;
        }
    }

    private readFileFromEmFs(fs: EmscriptenFS, filename: string): VirtualFile {
        if (typeof fs.readFile === "function") {
            const bytes = fs.readFile(filename);
            return VirtualFile.fromBytes(new Uint8Array(bytes), filename);
        }
        const stat = fs.stat(filename);
        const fd = fs.open(filename, "r");
        const buffer = new Uint8Array(stat.size);
        fs.read(fd, buffer, 0, stat.size, 0);
        fs.close(fd);
        return VirtualFile.fromBytes(buffer, filename);
    }

    private async promptFolderName(existingEntries: string[]): Promise<string | undefined> {
        const baseName = "imported-mod";
        let counter = 1;
        let proposedName = baseName;
        while (existingEntries.includes(proposedName)) {
            proposedName = `${baseName}-${counter}`;
            counter++;
        }
        return proposedName;
    }
}
