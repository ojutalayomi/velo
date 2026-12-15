import React from "react";

import { PostVideoPlayer } from "@/components/media/PostVideoPlayer";

import { VideoProps } from "../components/ImgVidProps";

const HOSTNAME = "https://s3.amazonaws.com/post-s/";

/** A video in the post viewer: the same player as the feed, showing the whole frame. */
const VideoDiv: React.FC<VideoProps> = ({ media, host }) => (
  <div className="flex h-full w-full items-center justify-center">
    <PostVideoPlayer src={host ? HOSTNAME + media : media} fit="contain" />
  </div>
);

export default VideoDiv;
