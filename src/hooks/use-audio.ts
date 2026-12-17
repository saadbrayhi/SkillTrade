// Stub hook - audio system removed
const disabledAudio = (() => {
    const noop: (...args: unknown[]) => void = () => undefined;
    const asyncNoop: (...args: unknown[]) => Promise<void> = async () => undefined;
    const dummyProfile = {
        name: "Default",
        tagline: "Atmosphere Recalibrated",
        masterPresenceDb: 0,
        masterWarmthDb: 0,
        masterStereoWidth: 1,
        masterComp: { threshold: -20, ratio: 4 },
        ambienceVolume: 0.5,
        ambienceLPF: 20000,
        ambienceHPF: 20,
        hoverThrottleMs: 100,
        clickHumanize: 0.01,
    };

    return {
        playSound: noop,
        playVoice: noop,
        startAmbience: asyncNoop,
        stopAmbience: noop,
        settings: { masterVolume: 0, sfxEnabled: false, voiceEnabled: false },
        updateSettings: noop,
        isUnlocked: false,
        atmospheres: {
            programmer: dummyProfile,
            "elite-light": dummyProfile,
            "elite-dark": dummyProfile,
            cybersecurity: dummyProfile,
            // Fallback for any old theme names
            maybach: dummyProfile,
            fbi: dummyProfile,
            neon: dummyProfile,
            light: dummyProfile,
        },
        updateAtmosphereProfile: noop,
    };
})();

export const useAudio = () => disabledAudio;
