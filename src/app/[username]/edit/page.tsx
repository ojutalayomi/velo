"use client";
import { ArrowLeft, Camera, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useRef, ChangeEvent, useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "@/lib/toast";

import { LocationPicker } from "@/components/LocationPicker";
import { useRenameWarning } from "@/components/settings/useRenameWarning";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";
import { BUCKETNAME, S3UploadBody, s3ObjectUrl } from "@/lib/types/s3";
import { cn } from "@/lib/utils";
import { RootState } from "@/redux/store";
import { updateUserData } from "@/redux/userSlice";


export default function EditProfile() {
  const dispatch = useDispatch();
  const userdata = useSelector((state: RootState) => state.user.userdata);
  const router = useRouter();
  const navigate = useNavigateWithHistory();
  const [isLoading, setIsLoading] = useState(false);
  const { confirmRename, renameWarning } = useRenameWarning(userdata);
  const [locationOpen, setLocationOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    bio: "",
    location: "",
    website: "",
    displayPicture: "",
    coverPhoto: "",
    username: "",
    dob: "",
    isPrivate: false,
    theme: "system" as "system" | "light" | "dark",
  });

  const [selectedFiles, setSelectedFiles] = useState<{
    displayPicture?: File;
    coverPhoto?: File;
  }>({});

  const dpInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setFormData({
        name: userdata.name || "",
        bio: userdata.bio || "",
        location: userdata.location || "",
        website: userdata.website || "",
        displayPicture: userdata.displayPicture || "",
        coverPhoto: userdata.coverPhoto || "",
        username: userdata.username || "",
        dob: userdata.dob ? userdata.dob.slice(0, 10) : "",
        isPrivate: !!userdata.isPrivate,
        theme: userdata.theme || "system",
      });
    }, 100);
    return () => clearTimeout(t);
  }, [userdata]);

  const handleInputChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const uploadImage = async (file: File, type: "displayPicture" | "coverPhoto") => {
    try {
      const res = await fetch("/api/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: S3UploadBody({
          filename: file.name,
          contentType: file.type,
          bucketName: type === "displayPicture" ? BUCKETNAME.PROFILE : BUCKETNAME.BANNER,
        }),
      });
      if (!res.ok) throw new Error("Failed to get upload URL");

      // The API returns a presigned POST, so the file must be sent to S3 itself.
      const { url, fields } = await res.json();
      const body = new FormData();
      Object.entries(fields as Record<string, string>).forEach(([k, v]) => body.append(k, v));
      body.append("file", file);

      const uploadRes = await fetch(url, { method: "POST", body });
      if (!uploadRes.ok) throw new Error("Upload failed");

      return s3ObjectUrl(url, fields.key);
    } catch (error) {
      console.error(error);
      return null;
    }
  };

  const handleImageChange = async (
    e: ChangeEvent<HTMLInputElement>,
    type: "displayPicture" | "coverPhoto"
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      // 5MB limit
      toast.error("File too large", {
        description: "Please upload an image smaller than 5MB",
      });
      return;
    }

    // Store the file for later upload
    setSelectedFiles((prev) => ({
      ...prev,
      [type]: file,
    }));

    // Create a temporary URL for preview
    const previewUrl = URL.createObjectURL(file);
    setFormData((prev) => ({
      ...prev,
      [type]: previewUrl,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await confirmRename(formData))) return;
    setIsLoading(true);

    try {
      let displayPictureUrl = formData.displayPicture;
      let coverPhotoUrl = formData.coverPhoto;

      // Only upload if new files were selected
      if (selectedFiles.displayPicture) {
        const uploaded = await uploadImage(selectedFiles.displayPicture, "displayPicture");
        if (!uploaded) throw new Error("Profile picture upload failed");
        displayPictureUrl = uploaded;
      }
      if (selectedFiles.coverPhoto) {
        const uploaded = await uploadImage(selectedFiles.coverPhoto, "coverPhoto");
        if (!uploaded) throw new Error("Cover photo upload failed");
        coverPhotoUrl = uploaded;
      }

      const res = await fetch("/api/user/update", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...formData,
          displayPicture: displayPictureUrl.startsWith("blob:") ? "" : displayPictureUrl,
          coverPhoto: coverPhotoUrl.startsWith("blob:") ? "" : coverPhotoUrl,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => null);
        throw new Error(err?.message || "Update failed");
      }

      const data = await res.json();
      dispatch(updateUserData(data.data));

      toast.success("Profile updated successfully");
      router.push(`/${data.data?.username || userdata.username}`);
    } catch (error) {
      console.error(error);
      toast.error(error instanceof Error ? error.message : "Error updating profile");
    } finally {
      setIsLoading(false);
    }
  };

  const coverSrc = formData.coverPhoto || userdata.coverPhoto;
  const pictureSrc = formData.displayPicture || userdata.displayPicture;
  const initials = `${userdata.firstname?.[0] ?? ""}${userdata.lastname?.[0] ?? ""}`;

  return (
    <div className="h-screen max-h-screen w-full flex-1 overflow-auto">
      {/* Save lives in the bar so it is always in reach, however long the form gets. */}
      <div className="sticky top-0 z-20 flex h-14 w-full items-center gap-3 border-b bg-white/80 px-3 backdrop-blur-lg dark:border-zinc-800 dark:bg-black/70">
        <button
          type="button"
          aria-label="Back"
          onClick={() => navigate()}
          className="flex size-9 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-zinc-800"
        >
          <ArrowLeft className="size-5" />
        </button>
        <h1 className="flex-1 text-lg font-semibold">Edit profile</h1>
        <Button
          type="submit"
          form="edit-profile-form"
          disabled={isLoading}
          className="h-9 rounded-full bg-brand px-5 text-white hover:bg-brand/90"
        >
          {isLoading ? (
            <>
              <Loader2 className="animate-spin" />
              Saving...
            </>
          ) : (
            "Save"
          )}
        </Button>
      </div>

      <form id="edit-profile-form" onSubmit={handleSubmit} className="mx-auto max-w-2xl pb-12">
        {/* Cover and picture: a small camera button on each instead of a dark veil over them. */}
        <div className="relative h-36 w-full bg-linear-to-br from-brand/35 via-brand/15 to-transparent sm:h-44">
          {coverSrc && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverSrc} alt="" data-s3-url={coverSrc} className="size-full object-cover" />
          )}
          <button
            type="button"
            aria-label="Change cover photo"
            onClick={() => coverInputRef.current?.click()}
            className="absolute right-3 top-3 flex size-9 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/70"
          >
            <Camera className="size-4" />
          </button>
          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleImageChange(e, "coverPhoto")}
          />
        </div>

        <div className="px-4">
          <div className="relative -mt-12 size-24">
            <Avatar
              className="size-24 border-4 border-white dark:border-black"
              data-s3-url={pictureSrc}
            >
              <AvatarImage src={pictureSrc} />
              <AvatarFallback className="text-2xl capitalize">{initials}</AvatarFallback>
            </Avatar>
            <button
              type="button"
              aria-label="Change profile photo"
              onClick={() => dpInputRef.current?.click()}
              className="absolute bottom-0 right-0 flex size-8 items-center justify-center rounded-full border-2 border-white bg-brand text-white transition-colors hover:bg-brand/90 dark:border-black"
            >
              <Camera className="size-4" />
            </button>
            <input
              ref={dpInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleImageChange(e, "displayPicture")}
            />
          </div>

          <div className="mt-6 space-y-6">
            <Section title="About you">
              <Field label="Name" htmlFor="name">
                <Input
                  id="name"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  maxLength={50}
                />
              </Field>

              <Field
                label="Username"
                htmlFor="username"
                hint="You can change your username once every 30 days."
              >
                <Input
                  id="username"
                  name="username"
                  value={formData.username}
                  onChange={handleInputChange}
                  maxLength={20}
                  pattern="[A-Za-z0-9_]{3,20}"
                  title="3-20 letters, numbers or underscores"
                  autoCapitalize="none"
                />
              </Field>

              <Field label="Bio" htmlFor="bio" hint={`${formData.bio.length}/160`} hintRight>
                <Textarea
                  id="bio"
                  name="bio"
                  value={formData.bio}
                  onChange={handleInputChange}
                  maxLength={160}
                  rows={3}
                />
              </Field>
            </Section>

            <Section title="Details">
              <Field label="Location" htmlFor="location">
                <Input
                  id="location"
                  name="location"
                  value={formData.location}
                  readOnly
                  onClick={() => setLocationOpen(true)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setLocationOpen(true);
                    }
                  }}
                  className="cursor-pointer"
                  placeholder="Select location"
                />
                <LocationPicker
                  key={locationOpen ? "open" : "closed"}
                  open={locationOpen}
                  onOpenChange={setLocationOpen}
                  onSelect={(loc) =>
                    setFormData((prev) => ({ ...prev, location: loc.name.slice(0, 30) }))
                  }
                  initial={formData.location ? { name: formData.location } : null}
                />
              </Field>

              <Field label="Website" htmlFor="website">
                <Input
                  id="website"
                  name="website"
                  type="url"
                  value={formData.website}
                  onChange={handleInputChange}
                  placeholder="https://"
                />
              </Field>

              <Field label="Date of birth" htmlFor="dob">
                <Input
                  id="dob"
                  name="dob"
                  type="date"
                  value={formData.dob}
                  onChange={handleInputChange}
                  max={new Date().toISOString().slice(0, 10)}
                />
              </Field>
            </Section>

            <Section title="Preferences">
              <div>
                <Label id="theme-label">Theme</Label>
                {/* Same pills as the tabs: one tap, no dropdown. */}
                <div role="radiogroup" aria-labelledby="theme-label" className="mt-1.5 flex gap-2">
                  {(["system", "light", "dark"] as const).map((theme) => (
                    <button
                      key={theme}
                      type="button"
                      role="radio"
                      aria-checked={formData.theme === theme}
                      onClick={() => setFormData((prev) => ({ ...prev, theme }))}
                      className={cn(
                        "flex-1 cursor-pointer rounded-full py-1.5 text-sm capitalize shadow-bar dark:shadow-bar-dark",
                        formData.theme === theme && "bg-brand text-white"
                      )}
                    >
                      {theme}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-start justify-between gap-4">
                <div>
                  <Label id="private-label" className="block">
                    Private account
                  </Label>
                  <p id="private-hint" className="mt-0.5 text-xs text-gray-500">
                    Only people you approve can follow you and see your posts, followers and following lists. People who already follow you stay.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={formData.isPrivate}
                  aria-labelledby="private-label"
                  aria-describedby="private-hint"
                  onClick={() => setFormData((prev) => ({ ...prev, isPrivate: !prev.isPrivate }))}
                  className={cn(
                    "relative mt-0.5 h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors",
                    formData.isPrivate ? "bg-brand" : "bg-gray-300 dark:bg-zinc-700"
                  )}
                >
                  <span
                    className={cn(
                      "absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform",
                      formData.isPrivate && "translate-x-5"
                    )}
                  />
                </button>
              </div>
            </Section>
          </div>
        </div>
      </form>
      {renameWarning}
    </div>
  );
}

/** A titled group of fields, in a bordered card. */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-sm font-semibold text-gray-600 dark:text-gray-400">{title}</h2>
      <div className="space-y-4 rounded-2xl border border-gray-200 p-4 dark:border-zinc-800">
        {children}
      </div>
    </section>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  hintRight = false,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  hintRight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <Label htmlFor={htmlFor}>{label}</Label>
        {hint && hintRight && <span className="text-xs tabular-nums text-gray-500">{hint}</span>}
      </div>
      {children}
      {hint && !hintRight && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
