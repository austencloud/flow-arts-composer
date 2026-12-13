/** A reactive stand-in for Create's sequence and its in-place player. */
export function fakeCreate() {
  let sequence = $state<{ id: string; steps: unknown[] } | null>(null);
  let playback = $state.raw<object | null>(null);
  let preparation = $state.raw<object | null>(null);
  let playing = false;
  let viewerOpen = $state(false);

  return {
    createState: {
      isPersistenceInitialized: true,
      hasSequence: () => sequence !== null,
      getActiveTabSequenceState: () => ({ currentSequence: sequence }),
    },
    panelState: {
      get workspacePlayback() {
        return playback;
      },
      get workspacePlaybackPreparation() {
        return preparation;
      },
      get isWorkspacePlaybackPlaying() {
        return !!playback && playing;
      },
      get isSequenceViewerOpen() {
        return viewerOpen;
      },
    },
    make(id: string) {
      sequence = { id, steps: [1, 2, 3, 4] };
    },
    /** Play: the player loads, then runs. */
    play() {
      preparation = {};
    },
    ready() {
      playback = preparation;
      preparation = null;
      playing = true;
    },
    pause() {
      playing = false;
    },
    close() {
      playback = null;
      preparation = null;
      playing = false;
    },
    toViewer() {
      playback = null;
      viewerOpen = true;
    },
  };
}
