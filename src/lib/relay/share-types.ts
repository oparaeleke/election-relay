export type SharedClip = {
  name: string;
  pollingUnitId: string;
  cameraId: string;
  quality: string;
  lat: number;
  lng: number;
  startedAt: string;
  status: string;
};

export type SharedList = {
  title: string;
  clips: SharedClip[];
};

export type SharedPage = {
  kind: "video" | "list" | "collection";
  title: string;
  description: string;
  origin: string;
  path: string;
  clips: SharedClip[];
  lists: SharedList[];
};
