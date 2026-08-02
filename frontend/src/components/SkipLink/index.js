import React from "react";
import { makeStyles } from "@material-ui/core/styles";

const useStyles = makeStyles((theme) => ({
  link: {
    position: "fixed",
    top: theme.spacing(1),
    left: theme.spacing(1),
    zIndex: theme.zIndex.tooltip + 1,
    padding: theme.spacing(1, 2),
    color: theme.palette.common.white,
    backgroundColor: theme.palette.primary.dark,
    borderRadius: 4,
    transform: "translateY(-180%)",
    transition: "transform 120ms ease-out",
    "&:focus": {
      transform: "translateY(0)",
    },
  },
}));

const SkipLink = ({ target = "main-content", children = "Ir para o conteúdo principal" }) => {
  const classes = useStyles();

  return (
    <a className={classes.link} href={`#${target}`}>
      {children}
    </a>
  );
};

export default SkipLink;
