import React from "react";
import { IconButton, Tooltip } from "@material-ui/core";

const AccessibleIconButton = ({ label, children, disabled, ...props }) => {
  const accessibleLabel = label || props["aria-label"] || props.title || "Ação";
  const { style, ...buttonProps } = props;

  const button = (
    <IconButton
      {...buttonProps}
      style={{ minWidth: 44, minHeight: 44, ...style }}
      type={buttonProps.type || "button"}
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
