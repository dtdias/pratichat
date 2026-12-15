import React, { useState, useRef, useEffect, useContext } from "react";

import { useHistory } from "react-router-dom";
import { SocketContext } from "../../context/Socket/SocketContext";

import useSound from "use-sound";

import Popover from "@material-ui/core/Popover";
import AccessibleIconButton from "../AccessibleIconButton";
import List from "@material-ui/core/List";
import ListItem from "@material-ui/core/ListItem";
import ListItemText from "@material-ui/core/ListItemText";
import { makeStyles } from "@material-ui/core/styles";
import Badge from "@material-ui/core/Badge";
import ChatIcon from "@material-ui/icons/Chat";

import TicketListItem from "../TicketListItemCustom";
import useTickets from "../../hooks/useTickets";
import alertSound from "../../assets/sound.mp3";
import { AuthContext } from "../../context/Auth/AuthContext";
import { i18n } from "../../translate/i18n";
import { toast } from "react-toastify";

const useStyles = makeStyles(theme => ({
	tabContainer: {
		overflowY: "auto",
		maxHeight: 420,
		...theme.scrollbarStyles,
	},
	popoverPaper: {
		width: 440,
		maxWidth: "calc(100vw - 24px)",
		marginLeft: theme.spacing(2),
		marginRight: theme.spacing(1),
		[theme.breakpoints.down("sm")]: {
			width: 320,
			maxWidth: "calc(100vw - 16px)",
		},
	},
	toast: {
		width: "420px !important",
		maxWidth: "calc(100vw - 24px) !important",
		padding: "0 !important",
	},
	toastBody: {
		width: "100%",
		padding: "0 !important",
		margin: "0 !important",
	},
	noShadow: {
		boxShadow: "none !important",
	},
}));

const NotificationsPopOver = ({ volume }) => {
	const classes = useStyles();

	const history = useHistory();
	const { user } = useContext(AuthContext);
	const ticketIdUrl = +history.location.pathname.split("/")[2];
	const ticketIdRef = useRef(ticketIdUrl);
	const [anchorEl, setAnchorEl] = useState(null);
	const [notifications, setNotifications] = useState([]);

  const { tickets } = useTickets({ withUnreadMessages: "true" });

  const [play] = useSound(alertSound, { volume });
  const soundAlertRef = useRef();

	const historyRef = useRef(history);

  const socketManager = useContext(SocketContext);

	useEffect(() => {
		soundAlertRef.current = play;
	}, [play]);

	useEffect(() => {
		setNotifications(tickets);
	}, [tickets]);

	useEffect(() => {
		ticketIdRef.current = ticketIdUrl;
	}, [ticketIdUrl]);

	useEffect(() => {
    const socket = socketManager.getSocket(user.companyId);

		socket.on("ready", () => socket.emit("joinNotification"));

		socket.on(`company-${user.companyId}-ticket`, data => {
			if (data.action === "updateUnread" || data.action === "delete") {
				toast.dismiss(String(data.ticketId));
				setNotifications(prevState => {
					return prevState.filter(ticket => ticket.id !== data.ticketId);
				});
			}
		});

		socket.on(`company-${user.companyId}-appMessage`, data => {
			if (
				data.action === "create" && !data.message.fromMe &&
				!data.message.read &&
				(user?.profile === "admin" || data.ticket.userId === user?.id || !data.ticket.userId) &&
				(user?.profile === "admin" || user?.queues?.some(queue => queue.id === data.ticket.queueId) || !data.ticket.queueId)
			) {
				setNotifications(prevState => {
					const withoutTicket = prevState.filter(ticket => ticket.id !== data.ticket.id);
					return [data.ticket, ...withoutTicket];
				});

				const shouldNotNotificate =
					(data.message.ticketId === ticketIdRef.current &&
						document.visibilityState === "visible") ||
					(data.ticket.userId && data.ticket.userId !== user?.id) ||
					data.ticket.isGroup;

				if (shouldNotNotificate) return;

				handleNotifications(data);
			}
		});

		return () => {
			socket.disconnect();
		};
	}, [user, socketManager]);

	const handleNotifications = data => {
		const { ticket } = data;

		toast.info(
			<TicketListItem ticket={ticket} compact />,
			{
				toastId: String(ticket.id),
				position: "bottom-right",
				className: classes.toast,
				bodyClassName: classes.toastBody,
				onClick: () => {
					window.focus();
					historyRef.current.push(`/tickets/${ticket.uuid}`);
				}
			}
		);

		soundAlertRef.current();
	};

	const handleClick = event => {
		setAnchorEl(prevState => prevState ? null : event.currentTarget);
	};

	const handleClickAway = () => {
		setAnchorEl(null);
	};

	const NotificationTicket = ({ children }) => {
		return <div onClick={handleClickAway}>{children}</div>;
	};

	return (
		<>
			<AccessibleIconButton
				label="Abrir notificações"
				onClick={handleClick}
				aria-label="Open Notifications"
				color="inherit"
				style={{color:"white"}}
			>
				<Badge overlap="rectangular" badgeContent={notifications.length} color="secondary">
					<ChatIcon />
				</Badge>
			</AccessibleIconButton>
			<Popover
				disableScrollLock
				open={Boolean(anchorEl)}
				anchorEl={anchorEl}
				anchorOrigin={{
					vertical: "bottom",
					horizontal: "right",
				}}
				transformOrigin={{
					vertical: "top",
					horizontal: "right",
				}}
				classes={{ paper: classes.popoverPaper }}
				onClose={handleClickAway}
			>
				<List dense className={classes.tabContainer}>
					{notifications.length === 0 ? (
						<ListItem>
							<ListItemText>{i18n.t("notifications.noTickets")}</ListItemText>
						</ListItem>
					) : (
						notifications.map(ticket => (
							<NotificationTicket key={ticket.id}>
								<TicketListItem ticket={ticket} />
							</NotificationTicket>
						))
					)}
				</List>
			</Popover>
		</>
	);
};

export default NotificationsPopOver;
