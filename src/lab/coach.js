import { getFingerStates, pointingDirection, distance3D, pinchGeometry } from '../offscreen/gesture/GestureUtils.js';

export const guides = {
  PEACE:'Index aur middle finger se V banao. Baqi ungliyan band rakho.',
  PINCH:'Thumb aur index se O banao. Tips mila kar haath steady rakho.',
  FIST:'Chaaron ungliyan andar mor kar mutthi banao.',
  OPEN_PALM:'Paanchon ungliyan khol kar hatheli camera ki taraf rakho.',
  THUMBS_UP:'Mutthi band rakho aur angootha seedha upar karo.',
  THUMBS_DOWN:'Mutthi band rakho aur angootha seedha neeche karo.',
  POINT_LEFT:'Index finger left point karo. Baqi teen ungliyan mor kar steady rakho.',
  POINT_RIGHT:'Index finger right point karo. Baqi teen ungliyan mor kar steady rakho.',
  POINT_UP:'Index finger upar point karo. Baqi teen ungliyan mor kar steady rakho.',
  POINT_DOWN:'Index finger neeche point karo. Baqi teen ungliyan mor kar steady rakho.',
};

export function assess(key, hand, origin) {
  const hint = message => ({ok:false,message});
  const good = {ok:true,message:'Pose match lag raha hai. Haath steady rakho.'};
  if (!hand) return hint('Haath camera ke saamne lao.');
  if (hand.some(p=>p.x<.01 || p.x>.99 || p.y<.01 || p.y>.99))
    return hint('Poora haath frame ke andar rakho.');
  const {scale:width,gap,opposed}=pinchGeometry(hand);
  if (key==='PINCH') {
    if (width<.035) return hint('Haath thora qareeb lao.');
    if (gap>.275) return hint('Thumb aur index tips aur qareeb lao.');
    if (!opposed) return hint('Thumb aur index se gol O banao. Sirf tips milao.');
    return good;
  }
  if (width<.055) return hint('Haath thora qareeb lao aur hatheli camera ki taraf karo.');
  if (key.startsWith('POINT_')) {
    const point=pointingDirection(hand);
    return point?.label===key ? good : hint(guides[key]);
  }
  const [thumb,index,middle,ring,pinky]=getFingerStates(hand);
  const fingers=[index,middle,ring,pinky];
  if (key==='PEACE') {
    if (!index || !middle) return hint('Index aur middle finger seedhi karo.');
    if (ring || pinky) return hint('Ring finger aur chhoti ungli andar moro.');
    if (distance3D(hand[8],hand[12])<.32*width) return hint('Dono fingers mein V ka gap barhao.');
    return good;
  }
  if (key==='OPEN_PALM') return fingers.every(Boolean) && thumb ? good : hint(guides[key]);
  if (fingers.some(Boolean)) return hint('Index se chhoti ungli tak chaaron andar moro.');
  const rise=(hand[3].y-hand[4].y)/width;
  if (key==='FIST') return thumb && Math.abs(rise)>.2 ? hint('Angootha mutthi ke saath rakho.') : good;
  return (key==='THUMBS_UP'?rise:-rise)>.15 ? good : hint(guides[key]);
}
