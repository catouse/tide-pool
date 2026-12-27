import { angle, mix } from './math.js'

// The scene and picking share these poses. IDs, owners and behaviour always
// resolve to the current tick. Only continuous quantities get interpolated.
export function createFrame(pool) {
  const poses = []
  function track(source, keys) {
    const pose = Object.create(source)
    const before = { id: source.id }
    for (const key of keys) before[key] = source[key]
    poses.push({ source, pose, before, keys })
    return pose
  }
  const xyz = ['x', 'y', 'z']
  const view = track(pool, ['time', 'level', 'wet', 'day'])
  view.crabs = pool.crabs.map((c) => {
    const pose = track(c, [...xyz, 'yaw', 'gait', 'tuck', 'speed', 'elapsed', 'strain', 'brace', 'lean', 'guard', 'fatigue'])
    pose.feet = c.feet.map((f) => track(f, [...xyz, 'sink']))
    pose.claw = track(c.claw, [...xyz, 'weight', 'open'])
    return pose
  })
  view.fish = pool.fish.map((f) => track(f, [...xyz, 'yaw', 'beat', 'bank']))
  view.food = pool.food.map((f) => track(f, [...xyz, 'yaw']))
  view.snails = pool.snails.map((s) => track(s, [...xyz, 'yaw', 'active', 'reach']))
  view.shrimp = track(pool.shrimp, [...xyz, 'yaw', 'beat', 'speed', 'flick', 'pinch', 'left', 'right'])
  view.anemones = pool.anemones.map((a) => track(a, ['open']))
  view.shells = []
  const shellStart = poses.length
  let departures = pool.departures
  function additions() {
    if (departures !== pool.departures) {
      for (let i = view.shells.length - 1; i >= 0; i--) {
        if (pool.shells.some((s) => s.id === view.shells[i].id)) continue
        view.shells.splice(i, 1)
        poses.splice(shellStart + i, 1)
      }
      departures = pool.departures
    }
    while (view.shells.length < pool.shells.length) {
      view.shells.push(track(pool.shells[view.shells.length], [...xyz, 'yaw', 'pitch', 'roll', 'pooling', 'grit']))
    }
  }
  additions()

  function capture() {
    additions()
    for (const { source, before, keys } of poses) {
      before.id = source.id
      for (const key of keys) before[key] = source[key]
    }
  }
  let fraction = 1
  function sample(t) {
    fraction = t
    additions()
    for (const { source, pose, before, keys } of poses) {
      for (const key of keys) {
        const a = before[key],
          b = source[key]
        if (((key === 'elapsed' || key === 'pinch') && b < a) || before.id !== source.id) pose[key] = b
        else pose[key] = key === 'yaw' ? angle(a, b, t) : mix(a, b, t)
      }
    }
    return view
  }
  return { view, capture, sample, get fraction() { return fraction } }
}
