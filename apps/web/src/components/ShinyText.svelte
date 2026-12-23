<script lang="ts">
  interface Props {
    text: string;
    color?: string;
    shineColor?: string;
    speed?: number;
    class?: string;
  }

  let {
    text,
    color = '#10b981',
    shineColor = '#d1fae5',
    speed = 3.2,
    class: className = '',
  }: Props = $props();
</script>

<span
  class="cmpz-shiny-text {className}"
  style="--shine-base: {color}; --shine-highlight: {shineColor}; animation-duration: {speed}s;"
>{text}</span>
