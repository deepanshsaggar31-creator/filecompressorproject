<script lang="ts">
  interface Props {
    text: string;
    animateOn?: 'view' | 'hover';
    speed?: number;
    maxIterations?: number;
    characters?: string;
    class?: string;
    encryptedClass?: string;
  }

  let {
    text,
    animateOn = 'view',
    speed = 32,
    maxIterations = 9,
    characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
    class: className = '',
    encryptedClass = 'text-[#818cf8]',
  }: Props = $props();

  let shown = $state('');
  let scrambling = $state(false);
  let timer: ReturnType<typeof setInterval> | null = null;

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    scrambling = false;
  }

  function runScramble() {
    const target = text;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      shown = target;
      return;
    }
    stop();
    scrambling = true;
    let iter = 0;
    timer = setInterval(() => {
      iter += 1;
      const revealedCount = Math.floor((iter / maxIterations) * target.length);
      let next = '';
      for (let i = 0; i < target.length; i++) {
        const ch = target[i];
        if (ch === ' ' || i < revealedCount) {
          next += ch;
        } else {
          next += characters[Math.floor(Math.random() * characters.length)];
        }
      }
      shown = next;
      if (iter >= maxIterations) {
        shown = target;
        stop();
      }
    }, speed);
  }

  $effect(() => {
    const target = text;
    if (animateOn === 'view') {
      shown = target;
      runScramble();
    } else {
      shown = target;
    }
    return stop;
  });
</script>

<span
  role="presentation"
  onpointerenter={() => {
    if (animateOn === 'hover') runScramble();
  }}
  class="{className} {scrambling ? encryptedClass : ''}"
>{shown || text}</span>
