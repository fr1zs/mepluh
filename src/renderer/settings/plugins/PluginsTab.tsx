import { medalUi } from "../../medal/components";
import type { RendererPluginManager } from "../../pluginManager";
import type { SettingsContext } from "../context";
import { usePluginManager } from "../hooks";
import { Card } from "../ui/Card";
import { RestartNotice } from "../ui/RestartNotice";
import { TabPage } from "../ui/TabPage";
import { PluginCard } from "./PluginCard";
import { categoriesOf, filterPlugins, isStatusFilter, STATUS_FILTERS, type CategoryFilter, type StatusFilter } from "./pluginFilter";

const UpdatePluginConflictNotice = ({ manager }: { readonly manager: RendererPluginManager }) => {
    const { Button, Icon } = medalUi().components;
    const noAutoUpdate = manager.plugins.find(plugin => plugin.name === "NoAutoUpdate");
    const autoReinject = manager.plugins.find(plugin => plugin.name === "AutoReinject");
    if (!noAutoUpdate || !autoReinject) return null;
    if (!manager.settingsOf(noAutoUpdate).enabled || !manager.settingsOf(autoReinject).enabled) return null;

    return (
        <Card className="w-full">
            <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <Icon shape="warning" size={20} className="shrink-0 text-warning-500" />
                    <span className="text-sm text-foreground-0">
                        <b>NoAutoUpdate</b> and <b>AutoReinject</b> are both enabled. While NoAutoUpdate blocks Medal updates, AutoReinject will stay idle.
                    </span>
                </div>
                <Button variant="secondary" size="sm" className="shrink-0" onClick={() => void manager.setEnabled(noAutoUpdate, false)}>
                    Disable NoAutoUpdate
                </Button>
            </div>
        </Card>
    );
};

const Toolbar = ({
    query,
    onQuery,
    status,
    onStatus
}: {
    readonly query: string;
    readonly onQuery: (query: string) => void;
    readonly status: StatusFilter;
    readonly onStatus: (status: StatusFilter) => void;
}) => {
    const { InputGroup, InputGroupInput, InputGroupAddon, Icon, Select, SelectTrigger, SelectValue, SelectContent, SelectItem } = medalUi().components;
    return (
        <div className="flex w-full items-center gap-3">
            <InputGroup className="h-10 min-w-0 flex-1">
                <InputGroupAddon align="inline-start">
                    <Icon shape="search" size={16} />
                </InputGroupAddon>
                <InputGroupInput value={query} placeholder="Search plugins" onChange={event => onQuery(event.target.value)} />
            </InputGroup>
            <Select value={status} onValueChange={value => isStatusFilter(value) && onStatus(value)}>
                <SelectTrigger className="w-48" aria-label="Filter plugins">
                    <SelectValue>{STATUS_FILTERS[status]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {Object.entries(STATUS_FILTERS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                            {label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
};

export const createPluginsTab = ({ plugins: manager }: SettingsContext) => () => {
    usePluginManager(manager);
    const { React, components } = medalUi();
    const { Tabs, TabsList, TabsTrigger, EmptyState, Icon } = components;
    const [query, setQuery] = React.useState("");
    const [status, setStatus] = React.useState<StatusFilter>("all");
    const [category, setCategory] = React.useState<CategoryFilter>("All");
    const categories = categoriesOf(manager.plugins);
    const visible = filterPlugins(manager.plugins, plugin => manager.settingsOf(plugin).enabled, { query, status, category });

    return (
        <TabPage icon="shapes-filled" title="Plugins" description={`${manager.plugins.length} plugins. Toggle them here; patch-based plugins apply after a restart.`}>
            <RestartNotice manager={manager} />
            <UpdatePluginConflictNotice manager={manager} />
            <Toolbar query={query} onQuery={setQuery} status={status} onStatus={setStatus} />
            <Tabs variant="pill" value={category} onValueChange={value => setCategory(categories.find(candidate => candidate === value) ?? "All")} className="w-full">
                <TabsList>
                    {categories.map(name => (
                        <TabsTrigger key={name} value={name}>
                            {name}
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>
            {visible.length === 0 ? (
                <EmptyState icon={<Icon shape="search" />} header="No plugins match" subtext="Try a different search or filter." />
            ) : (
                <div className="grid w-full grid-cols-1 gap-3 md:grid-cols-2">
                    {visible.map(plugin => (
                        <PluginCard key={plugin.name} manager={manager} plugin={plugin} />
                    ))}
                </div>
            )}
        </TabPage>
    );
};
