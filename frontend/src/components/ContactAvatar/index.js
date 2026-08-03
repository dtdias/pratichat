import React, { useEffect, useState } from "react";

import Avatar from "@material-ui/core/Avatar";

const ContactAvatar = ({ contact, alt = "contact_image", ...props }) => {
  const profilePicUrl = contact?.profilePicUrl || "";
  const [imageError, setImageError] = useState(false);
  const initial = contact?.name?.trim()?.charAt(0)?.toUpperCase() || "?";

  useEffect(() => {
    setImageError(false);
  }, [profilePicUrl]);

  return (
    <Avatar
      {...props}
      alt={alt}
      src={profilePicUrl && !imageError ? profilePicUrl : undefined}
      onError={() => setImageError(true)}
    >
      {initial}
    </Avatar>
  );
};

export default ContactAvatar;
