/*---------------------------------------------------------------------------------------------
*  Copyright (c) Alessandro Fragnani. All rights reserved.
*  Licensed under the GPLv3 License. See License.md in the project root for license information.
*--------------------------------------------------------------------------------------------*/

import * as path from "path";
import * as vscode from "vscode";
import { CustomProjectLocator } from "../autodetect/abstractLocator";
import { FolderNode, ProjectNode } from "./nodes";
import { Container } from "../core/container";
import { addParentFolderToDuplicates, PathUtils } from "../utils/path";
import { getGitBranch } from "../utils/git";

export class AutodetectProvider implements vscode.TreeDataProvider<ProjectNode | FolderNode> {

    public readonly onDidChangeTreeData: vscode.Event<ProjectNode | FolderNode | void>;

    private projectSource: CustomProjectLocator;
    private internalOnDidChangeTreeData: vscode.EventEmitter<ProjectNode | FolderNode | void> = new vscode.EventEmitter<ProjectNode | FolderNode | void>();

    constructor(projectSource: CustomProjectLocator) {
        this.projectSource = projectSource;
        this.onDidChangeTreeData = this.internalOnDidChangeTreeData.event;
    }

    public refresh(): void {
        this.internalOnDidChangeTreeData.fire();
    }

    public getTreeItem(element: ProjectNode | FolderNode): vscode.TreeItem {
        return element;
    }

    public getChildren(element?: ProjectNode | FolderNode): Thenable<(ProjectNode | FolderNode)[]> {

        if (element instanceof FolderNode) {
            return Promise.resolve(element.children);
        }

        // loop !!!
        return new Promise(resolve => {

            if (element) {

                const ll: ProjectNode[] = [];

                ll.push(new ProjectNode(element.label, vscode.TreeItemCollapsibleState.None, "git", element.preview, {
                    command: "_projectManager.open",
                    title: "",
                    arguments: [ element.preview.path ],
                }));

                resolve(ll);

            } else {

                // ROOT

                // raw list
                const lll: ProjectNode[] = [];

                // Locators (VSCode/Git/Mercurial/SVN)
                // this.projectSource.initializeCfg(this.projectSource.kind);

                const projectList = this.projectSource.getProjectList();
                if (projectList.length > 0) {
                    projectList.sort((n1, n2) => {
                        if (n1.name.toLowerCase() > n2.name.toLowerCase()) {
                            return 1;
                        }

                        if (n1.name.toLowerCase() < n2.name.toLowerCase()) {
                            return -1;
                        }

                        return 0;
                    });

                    const projectsWithParent = addParentFolderToDuplicates(projectList);
                    const showGitBranch = vscode.workspace.getConfiguration("projectManager").get<string>("git.showBranchName", "never");

                    for (let index = 0; index < projectsWithParent.length; index++) {
                        const dirinfo = projectsWithParent[ index ];

                        let detail = dirinfo.parent;
                        if (showGitBranch === "always" || showGitBranch === "onlyInSideBar") {
                            const gitBranch = getGitBranch(dirinfo.path);
                            if (gitBranch) {
                                if (detail) {
                                    // Has parent folder info (duplicates), combine with branch
                                    detail = `${detail} | ${gitBranch}`;
                                } else {
                                    // No parent folder info, show just the branch
                                    detail = gitBranch;
                                }
                            }
                        }

                        lll.push(new ProjectNode(dirinfo.name, vscode.TreeItemCollapsibleState.None,
                            dirinfo.icon, {
                                name: dirinfo.name,
                                detail: detail,
                                path: dirinfo.path
                            }, {
                                command: "_projectManager.open",
                                title: "",
                                arguments: [ dirinfo.path, dirinfo.name ],
                            }));
                    }
                }

                resolve(this.groupByFolder(lll));
            }
        });
    }

    private groupByFolder(nodes: ProjectNode[]): (ProjectNode | FolderNode)[] {
        if (this.projectSource.displayName !== "Git") {
            return nodes;
        }

        const config = vscode.workspace.getConfiguration("projectManager");
        const position = config.get<string>("git.foldersPosition", "bottom");
        const folders: FolderNode[] = [];
        let remaining = nodes;

        for (const groupFolder of config.get<string[]>("git.groupFolders", [])) {
            const folderPath = path.resolve(PathUtils.expandHomePath(groupFolder));
            const children: ProjectNode[] = [];
            const others: ProjectNode[] = [];
            for (const node of remaining) {
                (this.isInsideFolder(node.preview.path, folderPath) ? children : others).push(node);
            }

            if (children.length > 0) {
                folders.push(new FolderNode(path.basename(folderPath), folderPath, children, position === "alphabetical"));
                remaining = others;
            }
        }

        switch (position) {
            case "top":
                return [...folders, ...remaining];
            case "alphabetical": {
                const nameOf = (node: ProjectNode | FolderNode) =>
                    (node instanceof FolderNode ? node.name : node.label).toLowerCase();
                return [...folders, ...remaining].sort((a, b) =>
                    nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : 0);
            }
            default:
                return [...remaining, ...folders];
        }
    }

    private isInsideFolder(projectPath: string, folderPath: string): boolean {
        // path.relative is case-insensitive on Windows
        const relative = path.relative(folderPath, projectPath);
        return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
    }

    public async showTreeView(): Promise<void> {

        // The "auto-detected" views depends if some project have been detected
        // this.projectSource.initializeCfg(this.projectSource.kind);
        if (!this.projectSource.isAlreadyLocated()) {
            await this.projectSource.locateProjects();
        }

        const projectList = this.projectSource.getProjectList();
        if (this.projectSource.displayName === "Git") {
            const hideGitWelcome = Container.context.globalState.get<boolean>("hideGitWelcome", false);
            vscode.commands.executeCommand("setContext", "projectManager.canShowTreeView" + this.projectSource.displayName,
                projectList.length > 0 || !hideGitWelcome);
        } else {
            vscode.commands.executeCommand("setContext", "projectManager.canShowTreeView" + this.projectSource.displayName,
                projectList.length > 0);
        }
        return;
    }

}
