import React from "react";
import { IconButton, Tooltip } from "@material-ui/core";

const AccessibleIconButton = ({ label, children, disabled, ...props }) => {
  if (!label) {
    throw new Error("AccessibleIconButton requires a non-empty label");
  }

  const button = (
    <IconButton
      {...props}
      type={props.type || "button"}
      aria-label={label}
      disabled={disabled}
    >
      {children}
    </IconButton>
  );

  return (
    <Tooltip title={label} arrow enterDelay={400} enterTouchDelay={700}>
      {disabled ? <span>{button}</span> : button}
    </Tooltip>
  );
};

export default AccessibleIconButton;
