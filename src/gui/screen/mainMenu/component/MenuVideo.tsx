import React from "react";
import { CompositeDisposable } from "../../../../util/disposable/CompositeDisposable";
import { Engine } from "../../../../engine/Engine";
const mimeTypeMap = new Map([
    ["mp4", "video/mp4"],
    ["webm", "video/webm"],
]);
interface MenuVideoProps {
    src: string | File | undefined;
}
interface MenuVideoState {
    videoFailed: boolean;
}
export class MenuVideo extends React.Component<MenuVideoProps, MenuVideoState> {
    private el: HTMLDivElement | null = null;
    private disposables: CompositeDisposable = new CompositeDisposable();
    private disposed: boolean = false;
    private timeoutId?: number;
    constructor(props: MenuVideoProps) {
        super(props);
        this.state = { videoFailed: false };
    }
    private renderFallbackBanner() {
        const activeMod = Engine.getActiveMod();
        const isGonghui = activeMod === "gonghui";
        return React.createElement(
            "div",
            {
                className: "video-wrapper",
                style: {
                    position: "relative",
                    width: "632px",
                    height: "570px",
                    padding: "46px 42px 48px 42px",
                    boxSizing: "border-box",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    pointerEvents: "none",
                },
            },
            React.createElement(
                "div",
                {
                    style: {
                        width: "100%",
                        height: "100%",
                        borderRadius: "28px",
                        position: "relative",
                        overflow: "hidden",
                        background:
                            "radial-gradient(ellipse at 50% 42%, rgba(165, 18, 18, 0.92) 0%, rgba(74, 8, 10, 0.96) 54%, rgba(18, 4, 6, 0.99) 100%)",
                        boxShadow:
                            "inset 0 0 60px rgba(0, 0, 0, 0.92), inset 0 0 18px rgba(255, 68, 44, 0.35)",
                        border: "2px solid rgba(255, 90, 60, 0.35)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        textAlign: "center",
                        fontFamily: "'Microsoft YaHei', 'PingFang SC', 'SimHei', sans-serif",
                    },
                },
                // Tactical Radar Grid SVG overlay
                React.createElement("div", {
                    style: {
                        position: "absolute",
                        inset: 0,
                        backgroundImage:
                            "repeating-linear-gradient(0deg, rgba(255, 90, 70, 0.07) 0px, rgba(255, 90, 70, 0.07) 1px, transparent 1px, transparent 4px), " +
                            "radial-gradient(circle at 50% 50%, transparent 0, transparent 74px, rgba(255, 110, 80, 0.16) 75px, transparent 76px, transparent 149px, rgba(255, 110, 80, 0.14) 150px, transparent 151px, transparent 224px, rgba(255, 110, 80, 0.12) 225px, transparent 226px)",
                    },
                }),
                // Top command classification bar
                React.createElement(
                    "div",
                    {
                        style: {
                            position: "relative",
                            zIndex: 2,
                            fontSize: "12px",
                            letterSpacing: "4px",
                            color: "#ffd685",
                            textShadow: "0 0 8px rgba(255, 160, 60, 0.7)",
                            marginBottom: "14px",
                            fontWeight: 700,
                        },
                    },
                    "COMMAND & CONQUER · RED ALERT 2"
                ),
                // Golden Star Emblem
                React.createElement(
                    "div",
                    {
                        style: {
                            position: "relative",
                            zIndex: 2,
                            width: "84px",
                            height: "84px",
                            borderRadius: "50%",
                            border: "2px solid rgba(255, 206, 92, 0.85)",
                            background: "radial-gradient(circle, rgba(210, 26, 20, 0.95) 0%, rgba(110, 8, 8, 0.95) 75%)",
                            boxShadow: "0 0 28px rgba(255, 70, 36, 0.65), inset 0 0 14px rgba(255, 220, 120, 0.4)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            marginBottom: "18px",
                        },
                    },
                    React.createElement(
                        "span",
                        {
                            style: {
                                fontSize: "46px",
                                lineHeight: 1,
                                color: "#ffd966",
                                textShadow: "0 2px 10px rgba(255, 190, 40, 0.9)",
                                transform: "translateY(-2px)",
                            },
                        },
                        "★"
                    )
                ),
                // Main Chinese Title
                React.createElement(
                    "div",
                    {
                        style: {
                            position: "relative",
                            zIndex: 2,
                            fontSize: "40px",
                            fontWeight: 900,
                            letterSpacing: "6px",
                            color: "#fff2c6",
                            textShadow:
                                "0 3px 0 #7a0909, 0 6px 18px rgba(0, 0, 0, 0.95), 0 0 24px rgba(255, 92, 48, 0.85)",
                            marginBottom: "8px",
                        },
                    },
                    isGonghui ? "共和国之辉 HD" : "红色警戒 2 HD"
                ),
                // Subtitle
                React.createElement(
                    "div",
                    {
                        style: {
                            position: "relative",
                            zIndex: 2,
                            fontSize: "15px",
                            fontWeight: 700,
                            letterSpacing: "5px",
                            color: "#ffb499",
                            textShadow: "0 2px 6px rgba(0, 0, 0, 0.9)",
                            marginBottom: "28px",
                        },
                    },
                    isGonghui ? "REPUBLIC OF GLORY · 原版资产高清重制" : "RED ALERT 2 · WEB ENGINE HD"
                ),
                // Feature status badges
                React.createElement(
                    "div",
                    {
                        style: {
                            position: "relative",
                            zIndex: 2,
                            display: "flex",
                            flexDirection: "column",
                            gap: "8px",
                            alignItems: "center",
                        },
                    },
                    React.createElement(
                        "div",
                        {
                            style: {
                                padding: "5px 16px",
                                borderRadius: "4px",
                                background: "rgba(0, 0, 0, 0.55)",
                                border: "1px solid rgba(255, 200, 90, 0.45)",
                                color: "#ffe28a",
                                fontSize: "12px",
                                letterSpacing: "1px",
                            },
                        },
                        isGonghui
                            ? "已激活模组: 共和国之辉 (中国阵营 · 解放军 · 天启 · 光棱塔 · 歼十)"
                            : "原版规则已加载 · 支持 VXL 3D 体素坦克与 SHP 高清建筑"
                    ),
                    React.createElement(
                        "div",
                        {
                            style: {
                                padding: "4px 14px",
                                borderRadius: "4px",
                                background: "rgba(18, 46, 28, 0.65)",
                                border: "1px solid rgba(102, 232, 146, 0.45)",
                                color: "#98f5b8",
                                fontSize: "12px",
                                letterSpacing: "1px",
                            },
                        },
                        "Windows ↔ macOS 跨机局域网自动发现 · 原版全地图与全模式"
                    )
                )
            )
        );
    }
    render() {
        const src = this.props.src;
        const isGonghui = Engine.getActiveMod() === "gonghui";
        if (isGonghui || !src || this.state.videoFailed) {
            return this.renderFallbackBanner();
        }
        let url: string;
        let mimeType: string;
        if (typeof src === "string") {
            url = src;
            mimeType = mimeTypeMap.get(src.split("?")[0].split(".").pop() ?? "") ?? "video/webm";
        }
        else {
            url = URL.createObjectURL(src);
            mimeType = src.type;
            this.disposables.add(() => {
                URL.revokeObjectURL(url);
            });
        }
        return React.createElement("div", {
            className: "video-wrapper",
            ref: (ref) => (this.el = ref as HTMLDivElement),
            dangerouslySetInnerHTML: {
                __html: `
          <video style="outline: none;" loop playsinline muted autoplay>
              <source src="${url}" type="${mimeType}" />
          </video>
        `,
            },
        });
    }
    componentDidMount() {
        const src = this.props.src;
        const video = this.el?.querySelector("video");
        const logo = this.el?.querySelector("div");
        if (!src || !video || !logo) {
            console.log('[MenuVideo] No video source provided or elements not found');
            return;
        }
        if (src instanceof File && window.MediaSource) {
            const errorHandler = async () => {
                console.log('[MenuVideo] Video source error, trying MediaSource fallback');
                this.applyMediaSourceFallback(video, await src.arrayBuffer());
            };
            const source = video.querySelector("source");
            if (source) {
                source.addEventListener("error", errorHandler, { once: true });
                video.addEventListener("loadeddata", () => {
                    source.removeEventListener("error", errorHandler);
                    console.log('[MenuVideo] Video loaded successfully');
                });
            }
        }
        video.addEventListener("loadeddata", () => {
            logo.style.opacity = "";
            console.log('[MenuVideo] Video data loaded, showing logo');
        });
        video.addEventListener("error", (e) => {
            console.error('[MenuVideo] Video error:', e);
        });
    }
    private async applyMediaSourceFallback(video: HTMLVideoElement, buffer: ArrayBuffer): Promise<void> {
        if (!this.disposed) {
            const mediaSource = new MediaSource();
            mediaSource.addEventListener("sourceopen", () => {
                try {
                    const sourceBuffer = mediaSource.addSourceBuffer('video/webm; codecs="vp8"');
                    sourceBuffer.mode = "sequence";
                    sourceBuffer.appendBuffer(buffer);
                    this.timeoutId = setTimeout(() => this.processNextSegment(sourceBuffer, video, buffer), 1000);
                    this.disposables.add(() => {
                        if (this.timeoutId) {
                            clearTimeout(this.timeoutId);
                        }
                    });
                }
                catch (error) {
                    if ((error as Error).name !== "NotSupportedError") {
                        console.error(error);
                    }
                    return;
                }
            });
            const objectUrl = (video.src = URL.createObjectURL(mediaSource));
            this.disposables.add(() => {
                URL.revokeObjectURL(objectUrl);
            });
        }
    }
    private processNextSegment(sourceBuffer: SourceBuffer, video: HTMLVideoElement, buffer: ArrayBuffer): void {
        try {
            if (this.disposed || !sourceBuffer || sourceBuffer.updating) {
                return;
            }
            if (!sourceBuffer.buffered) {
                console.warn('[MenuVideo] SourceBuffer has been removed from MediaSource');
                return;
            }
            if (sourceBuffer.buffered.length > 0) {
                if (sourceBuffer.buffered.end(sourceBuffer.buffered.length - 1) - video.currentTime < 10) {
                    sourceBuffer.appendBuffer(buffer);
                }
                if (video.paused) {
                    video.play()?.catch((error) => console.error(error));
                }
            }
        }
        catch (error) {
            console.error('[MenuVideo] Error in processNextSegment:', error);
            return;
        }
        if (!this.disposed) {
            this.timeoutId = setTimeout(() => this.processNextSegment(sourceBuffer, video, buffer), 1000);
        }
    }
    componentWillUnmount() {
        this.disposables.dispose();
        this.disposed = true;
    }
}
