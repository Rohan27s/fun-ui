# Fun UI

Free React components with a bit of life in them. Play with them live at [rohangotwal.com/ui](https://rohangotwal.com/ui).

They only need React. If you use shadcn, one command adds the files. If you don't, copy the folder from [`components/`](components).

## Sunflower toggle

[![Sunflower toggle](previews/sunflower-toggle.webp)](https://rohangotwal.com/ui/sunflower-toggle)

A dark mode switch that blooms. The sunflower rolls across, its petals fly off and become fireflies, and they come home when it's light again.

```bash
npx shadcn@latest add https://rohangotwal.com/r/sunflower-toggle.json
```

```tsx
const [dark, setDark] = useState(false);

<SunflowerToggle checked={dark} onChange={setDark} size={64} />
```

[Demo and props](https://rohangotwal.com/ui/sunflower-toggle)

## Sheep loader

[![Sheep loader](previews/sheep-loader.webp)](https://rohangotwal.com/ui/sheep-loader)

A loading bar that fills with sheep. At 99% the last one doesn't fit, so it takes a run-up.

```bash
npx shadcn@latest add https://rohangotwal.com/r/sheep-loader.json
```

```tsx
<SheepLoader value={progress} onDone={() => setReady(true)} />
```

[Demo and props](https://rohangotwal.com/ui/sheep-loader)

## Train loader

[![Train loader](previews/train-loader.webp)](https://rohangotwal.com/ui/train-loader)

A loading bar two kids build while it loads. Stop halfway and she waits for the next piece. At 99% one is missing, so he fills the gap himself.

```bash
npx shadcn@latest add https://rohangotwal.com/r/train-loader.json
```

```tsx
<TrainLoader value={progress} onDone={() => setReady(true)} />
```

[Demo and props](https://rohangotwal.com/ui/train-loader)

## Caterpillar loader

[![Caterpillar loader](previews/caterpillar-loader.webp)](https://rohangotwal.com/ui/caterpillar-loader)

A loading bar that eats its leaf. At 99% he's too full for the last bite, and at 100 he pops into a butterfly.

```bash
npx shadcn@latest add https://rohangotwal.com/r/caterpillar-loader.json
```

```tsx
<CaterpillarLoader value={progress} onDone={() => setReady(true)} />
```

[Demo and props](https://rohangotwal.com/ui/caterpillar-loader)

## Bubble wrap to-do list

[![Bubble wrap to-do list](previews/bubble-wrap-list.webp)](https://rohangotwal.com/ui/bubble-wrap-list)

A to-do list where every checkbox is a bubble. Pop it to finish the task, press it again to fill it back up. Sound on.

```bash
npx shadcn@latest add https://rohangotwal.com/r/bubble-wrap-list.json
```

```tsx
<BubbleWrapList items={tasks} onChange={(id, done) => save(id, done)} />
```

[Demo and props](https://rohangotwal.com/ui/bubble-wrap-list)

## Bomb squad OTP

[![Bomb squad OTP](previews/bomb-squad-otp.webp)](https://rohangotwal.com/ui/bomb-squad-otp)

A verification code field guarded by a bomb squad of chicks. The right code puts the fuse out. The wrong one goes bang. Sound on.

```bash
npx shadcn@latest add https://rohangotwal.com/r/bomb-squad-otp.json
```

```tsx
<BombSquadOtp length={6} verify={checkCode} onDone={() => router.push("/welcome")} />
```

[Demo and props](https://rohangotwal.com/ui/bomb-squad-otp)

## Owl toggle

[![Owl toggle](previews/owl-toggle.webp)](https://rohangotwal.com/ui/owl-toggle)

A dark mode switch with an owl in it. He sleeps through light mode, wakes up in the dark and can't stop looking at your mouse. Sound on.

```bash
npx shadcn@latest add https://rohangotwal.com/r/owl-toggle.json
```

```tsx
const [dark, setDark] = useState(false);

<OwlToggle checked={dark} onChange={setDark} size={64} />
```

[Demo and props](https://rohangotwal.com/ui/owl-toggle)

## License

[MIT](LICENSE). Use them anywhere, paid work included. If you ship one, [show me on X](https://x.com/rohangotwal).
