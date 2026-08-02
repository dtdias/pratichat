import React from "react";
import { IconButton, Tooltip } from "@material-ui/core";

const AccessibleIconButton = ({ label, children, disabled, ...props }) => {
  const accessibleLabel = label || props["aria-label"] || props.title || "Ação";

  const button = (
    <IconButton
      {...props}
      type={props.type || "button"}
      aria-label={accessibleLabel}
      disabled={disabled}
    >
      {children}
    </IconButton>
  );

  return (
    <Tooltip title={accessibleLabel} arrow enterDelay={400} enterTouchDelay={700}>
      {disabled ? <span>{button}</span> : button}
    </Tooltip>
  );
};

export default AccessibleIconButton;
